using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;

public class CollectionEndpointTests : IDisposable
{
    private readonly string _dbPath = Path.Combine(Path.GetTempPath(), $"quotes-test-{Guid.NewGuid():N}.db");
    private readonly WebApplicationFactory<Program> _factory;

    public CollectionEndpointTests()
    {
        _factory = new WebApplicationFactory<Program>()
            .WithWebHostBuilder(b => b.UseSetting("ConnectionStrings:Quotes", $"Data Source={_dbPath}"));
    }

    [Fact]
    public async Task Adding_the_same_quote_twice_returns_400()
    {
        var client = await _factory.WithWebHostBuilder(b => b.UseTestAuth()).CreateClient().LoginAsync();
        var quote = await PostAsync<IdResponse>(client, "/api/quotes", new { author = "Ada", text = "Hello" });
        var collection = await PostAsync<IdResponse>(client, "/api/collections", new { name = "Favourites", ownerId = "owner-1" });

        var first = await client.PostAsJsonAsync($"/api/collections/{collection.Id}/items", new { quoteId = quote.Id });
        var second = await client.PostAsJsonAsync($"/api/collections/{collection.Id}/items", new { quoteId = quote.Id });

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, second.StatusCode);
        Assert.True(File.Exists(_dbPath));
    }

    private static async Task<T> PostAsync<T>(HttpClient client, string url, object body)
    {
        var response = await client.PostAsJsonAsync(url, body);
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }

    public void Dispose()
    {
        _factory.Dispose();
        SqliteConnection.ClearAllPools();
        File.Delete(_dbPath);
    }

    private record IdResponse(int Id);
}
