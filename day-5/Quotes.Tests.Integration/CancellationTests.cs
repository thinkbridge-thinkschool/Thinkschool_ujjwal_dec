// CancellationTests.cs
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

[Collection(SqlServerCollection.Name)]
public class CancellationTests(SqlServerFixture sql)
{
    // Records what happened inside the server during the request.
    private sealed class Probe
    {
        public volatile bool Slow;
        public volatile bool Saved;
        public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Cancelled { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    // Wraps the real repository. When Slow is on, GetByIdAsync waits until the request's token is cancelled.
    private sealed class SlowCollectionRepository(ICollectionRepository inner, Probe probe) : ICollectionRepository
    {
        public async Task<Collection?> GetByIdAsync(int id, CancellationToken ct)
        {
            if (probe.Slow)
            {
                probe.Started.TrySetResult();
               try { await Task.Delay(TimeSpan.FromSeconds(10), ct); }
                catch (OperationCanceledException) { probe.Cancelled.TrySetResult(); throw; }
            }
            return await inner.GetByIdAsync(id, ct);
        }

        public Task AddAsync(Collection collection, CancellationToken ct) => inner.AddAsync(collection, ct);

        public Task UpdateAsync(Collection collection, CancellationToken ct)
        {
            probe.Saved = true;
            return inner.UpdateAsync(collection, ct);
        }

        public Task<bool> DeleteAsync(int id, CancellationToken ct) => inner.DeleteAsync(id, ct);
    }

    [Fact]
    public async Task AddItem_ClientCancelsMidRequest_StopsWorkAndSavesNothing()
    {
        // Arrange: the real app (from the factory) with the collection repository wrapped in a slow one.
        var probe = new Probe();
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var client = await factory.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            s.AddScoped<CollectionRepository>();
            s.AddScoped<ICollectionRepository>(sp =>
                new SlowCollectionRepository(sp.GetRequiredService<CollectionRepository>(), probe));
        })).CreateClient().LoginAsync();

        // A quote and a collection, created normally.
        var quote = await (await client.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var collection = await (await client.PostAsJsonAsync("/api/collections", new { name = "Stoics", ownerId = "owner-1" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var collectionId = collection.GetProperty("id").GetInt32();

        // Act: start adding the quote, wait until the server is inside the repository, then cancel.
        probe.Slow = true;
        using var cts = new CancellationTokenSource();
        var request = client.PostAsJsonAsync($"/api/collections/{collectionId}/items",
            new { quoteId = quote.GetProperty("id").GetInt32() }, cts.Token);
        await probe.Started.Task.WaitAsync(TimeSpan.FromSeconds(5));
        cts.Cancel();
        var cancelled = await Record.ExceptionAsync(() => request);
        await probe.Cancelled.Task.WaitAsync(TimeSpan.FromSeconds(5));
        probe.Slow = false;
        var after = await client.GetFromJsonAsync<JsonElement>($"/api/collections/{collectionId}");

        // Assert: the client saw the cancellation, the token reached the repository, nothing was saved.
        Assert.IsAssignableFrom<OperationCanceledException>(cancelled);
        Assert.False(probe.Saved);
        Assert.Equal(0, after.GetProperty("items").GetArrayLength());
    }
}
