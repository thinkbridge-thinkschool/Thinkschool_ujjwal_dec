// OutboxTests.cs
// Day 20: transactional outbox (write side + relay), against real SQL Server. Consumer idempotency: ConsumerIdempotencyTests.
// The test host has no Service Bus, so OutboxRelay is not running: each test drives OutboxProcessor itself.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

[Collection(SqlServerCollection.Name)]
public class OutboxTests(SqlServerFixture sql)
{
    [Fact]
    public async Task Post_ValidQuote_SavesQuoteAndExactlyOneUnsentOutboxRow()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

        var response = await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var id = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
        Assert.True(await db.Quotes.AnyAsync(q => q.Id == id));

        var row = Assert.Single(await db.OutboxMessages.ToListAsync());
        Assert.Equal($"quote-created-{id}", row.MessageId);
        Assert.Equal("QuoteCreated", row.Type);
        Assert.Null(row.SentAt);
        Assert.Equal(0, row.Attempts);
        Assert.Null(row.LastError);

        var payload = JsonDocument.Parse(row.Payload).RootElement;
        Assert.Equal(id, payload.GetProperty("quoteId").GetInt32());
        Assert.Equal("Ada", payload.GetProperty("author").GetString());
        Assert.Equal("Hello", payload.GetProperty("text").GetString());
    }

    [Fact]
    public async Task Post_InvalidQuote_Returns400AndWritesNoOutboxRow()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

        var response = await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
        Assert.Equal(0, await db.OutboxMessages.CountAsync());
        Assert.Equal(0, await db.Quotes.CountAsync());
    }

    [Fact]
    public async Task ProcessBatch_PublisherFails_RowStaysUnsentWithOneAttempt_ThenLaterRunSendsIt()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var id = await CreateQuoteAsync(factory);
        var publisher = new FakePublisher { FailuresLeft = 1 };

        // Run 1: the broker is "down".
        Assert.Equal(0, await RunBatchAsync(factory, publisher));

        var afterFailure = await LoadSingleRowAsync(factory);
        Assert.Null(afterFailure.SentAt);
        Assert.Equal(1, afterFailure.Attempts);
        Assert.Equal("broker unavailable", afterFailure.LastError);
        Assert.Empty(publisher.Published);

        // Run 2: the broker is back.
        Assert.Equal(1, await RunBatchAsync(factory, publisher));

        var afterSuccess = await LoadSingleRowAsync(factory);
        Assert.NotNull(afterSuccess.SentAt);
        Assert.Equal(1, afterSuccess.Attempts);   // attempts counts failures only
        Assert.Equal([$"quote-created-{id}"], publisher.Published);

        // Run 3: nothing left to send.
        Assert.Equal(0, await RunBatchAsync(factory, publisher));
        Assert.Single(publisher.Published);
    }

    [Fact]
    public async Task ProcessBatch_CrashAfterPublishBeforeSave_NextRunPublishesSameMessageIdAgain()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var id = await CreateQuoteAsync(factory);
        var publisher = new FakePublisher();

        // Run 1: publish succeeds, then the "process dies" before SentAt is saved.
        await Assert.ThrowsAsync<SimulatedCrashException>(() =>
            RunBatchAsync(factory, publisher, new OutboxOptions { SimulateCrashAfterPublish = true }));

        var afterCrash = await LoadSingleRowAsync(factory);
        Assert.Null(afterCrash.SentAt);   // the database never learned it was sent
        Assert.Equal(0, afterCrash.Attempts);

        // Run 2 (the "restarted" app): the same row goes out again with the SAME MessageId.
        Assert.Equal(1, await RunBatchAsync(factory, publisher));

        Assert.Equal([$"quote-created-{id}", $"quote-created-{id}"], publisher.Published);
        Assert.NotNull((await LoadSingleRowAsync(factory)).SentAt);
    }

    [Fact]
    public async Task ProcessBatch_SimulatePublishFailure_CountsAsFailedAttemptAndDoesNotPublish()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        await CreateQuoteAsync(factory);
        var publisher = new FakePublisher();

        await RunBatchAsync(factory, publisher, new OutboxOptions { SimulatePublishFailure = true });

        var row = await LoadSingleRowAsync(factory);
        Assert.Null(row.SentAt);
        Assert.Equal(1, row.Attempts);
        Assert.Contains("Simulated publish failure", row.LastError);
        Assert.Empty(publisher.Published);
    }

    // --- helpers ---

    private static async Task<int> CreateQuoteAsync(QuotesApiFactory factory)
    {
        var writer = factory.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));
        var response = await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text = "Hello" });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    // A fresh scope (and DbContext) per run, as OutboxRelay does on every tick.
    private static async Task<int> RunBatchAsync(QuotesApiFactory factory, IQuoteEventPublisher publisher, OutboxOptions? options = null)
    {
        using var scope = factory.Services.CreateScope();
        var processor = new OutboxProcessor(
            scope.ServiceProvider.GetRequiredService<QuoteDbContext>(),
            publisher,
            factory.Clock,
            Options.Create(options ?? new OutboxOptions()),
            new ThrowingTerminator(),
            NullLogger<OutboxProcessor>.Instance);
        return await processor.ProcessBatchAsync(CancellationToken.None);
    }

    private static async Task<OutboxMessage> LoadSingleRowAsync(QuotesApiFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
        return Assert.Single(await db.OutboxMessages.AsNoTracking().ToListAsync());
    }

    private sealed class FakePublisher : IQuoteEventPublisher
    {
        public int FailuresLeft { get; set; }
        public List<string> Published { get; } = [];

        public Task PublishAsync(OutboxMessage message, CancellationToken ct)
        {
            if (FailuresLeft > 0)
            {
                FailuresLeft--;
                throw new InvalidOperationException("broker unavailable");
            }
            Published.Add(message.MessageId);
            return Task.CompletedTask;
        }
    }

    // Stands in for Environment.FailFast: stops ProcessBatchAsync at exactly the same point.
    private sealed class SimulatedCrashException(string reason) : Exception(reason);

    private sealed class ThrowingTerminator : IProcessTerminator
    {
        public void Terminate(string reason) => throw new SimulatedCrashException(reason);
    }
}
