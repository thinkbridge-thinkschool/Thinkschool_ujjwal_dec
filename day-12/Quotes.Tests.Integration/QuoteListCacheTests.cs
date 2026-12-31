// QuoteListCacheTests.cs
// Day 21: HybridCache on GET /api/quotes (L1 only in tests: the factory blanks Redis:Configuration).
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;

[Collection(SqlServerCollection.Name)]
public class QuoteListCacheTests(SqlServerFixture sql)
{
    private static HttpClient Writer(QuotesApiFactory f) =>
        f.CreateClientWithToken(AuthTestHelper.CreateToken("user-a", "quotes.write"));

    private static CacheMetrics Metrics(QuotesApiFactory f) => f.Services.GetRequiredService<CacheMetrics>();

    private static async Task<string[]> GetTexts(HttpClient client, string url = "/api/quotes")
    {
        var response = await client.GetAsync(url);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var json = await response.Content.ReadFromJsonAsync<JsonElement>();
        return json.EnumerateArray().Select(q => q.GetProperty("text").GetString()!).ToArray();
    }

    // Seeds straight through the repository. POST would also wake QuoteCreatedWorker, which reads the quote
    // a moment later and would add a stray command to the DB counter in tests that count commands exactly.
    private static async Task Seed(QuotesApiFactory f, params string[] texts)
    {
        using var scope = f.Services.CreateScope();
        var repo = scope.ServiceProvider.GetRequiredService<IQuoteRepository>();
        foreach (var text in texts)
            await repo.AddAsync(Quote.Create("Ada", text, DateTime.UtcNow, "user-a").Quote!, CancellationToken.None);
    }

    private static async Task<int> CreateQuote(HttpClient writer, string text)
    {
        var created = await writer.PostAsJsonAsync("/api/quotes", new { author = "Ada", text });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        return (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    [Fact]
    public async Task GetList_SecondIdenticalCall_DoesNotHitDatabase()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        await Seed(factory, "First");
        var client = factory.CreateAnonymousClient();
        var metrics = Metrics(factory);
        metrics.Reset();

        var first = await GetTexts(client, "/api/quotes?page=1&size=10");
        var commandsAfterFirst = metrics.DbCommands;
        var second = await GetTexts(client, "/api/quotes?page=1&size=10");

        Assert.True(commandsAfterFirst > 0);                     // the miss went to SQL Server
        Assert.Equal(commandsAfterFirst, metrics.DbCommands);    // the hit did not
        Assert.Equal(first, second);
        Assert.Equal(2, metrics.ListRequests);
        Assert.Equal(1, metrics.ListFactoryRuns);
    }

    [Fact]
    public async Task GetList_DifferentQueryParameters_UseDifferentEntries()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        await Seed(factory, "First", "Second");
        var client = factory.CreateAnonymousClient();
        var metrics = Metrics(factory);
        metrics.Reset();

        var page1 = await GetTexts(client, "/api/quotes?page=1&size=1");
        var page2 = await GetTexts(client, "/api/quotes?page=2&size=1");
        var size2 = await GetTexts(client, "/api/quotes?page=1&size=2");
        var page1Again = await GetTexts(client, "/api/quotes?page=1&size=1");

        Assert.Equal(["Second"], page1);
        Assert.Equal(["First"], page2);
        Assert.Equal(["Second", "First"], size2);
        Assert.Equal(page1, page1Again);
        Assert.Equal(3, metrics.ListFactoryRuns);   // one miss per distinct (page, size); the repeat is a hit
    }

    [Fact]
    public async Task GetList_AfterCreate_ReturnsFreshData()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = Writer(factory);
        await CreateQuote(writer, "First");
        var client = factory.CreateAnonymousClient();
        Assert.Equal(["First"], await GetTexts(client));   // now cached

        await CreateQuote(writer, "Second");

        Assert.Equal(["Second", "First"], await GetTexts(client));
    }

    [Fact]
    public async Task GetList_AfterUpdate_ReturnsFreshData()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var id = await CreateQuote(Writer(factory), "Original");
        var client = factory.CreateAnonymousClient();
        Assert.Equal(["Original"], await GetTexts(client));   // now cached

        // There is no update endpoint yet, so this goes through IQuoteRepository.UpdateAsync,
        // the same write path delete uses and any future update/restore endpoint will use.
        using (var scope = factory.Services.CreateScope())
        {
            var repo = scope.ServiceProvider.GetRequiredService<IQuoteRepository>();
            var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
            var quote = (await repo.GetByIdAsync(id, CancellationToken.None))!;
            db.Entry(quote).Property(q => q.Text).CurrentValue = "Edited";
            await repo.UpdateAsync(quote, CancellationToken.None);
        }

        Assert.Equal(["Edited"], await GetTexts(client));
    }

    [Fact]
    public async Task GetList_AfterDelete_ReturnsFreshData()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var writer = Writer(factory);
        await CreateQuote(writer, "Keep");
        var id = await CreateQuote(writer, "Remove");
        var client = factory.CreateAnonymousClient();
        Assert.Equal(["Remove", "Keep"], await GetTexts(client));   // now cached

        var delete = await writer.DeleteAsync($"/api/quotes/{id}");

        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        Assert.Equal(["Keep"], await GetTexts(client));
    }

    [Fact]
    public async Task GetList_100ConcurrentCallsOnEmptyCache_RunFactoryOnce()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        await Seed(factory, "First");
        var client = factory.CreateAnonymousClient();
        var metrics = Metrics(factory);
        metrics.Reset();

        var responses = await Task.WhenAll(Enumerable.Range(0, 100).Select(_ => client.GetAsync("/api/quotes")));

        Assert.All(responses, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(100, metrics.ListRequests);
        Assert.Equal(1, metrics.ListFactoryRuns);
    }

    [Fact]
    public async Task GetList_CacheDisabled_EveryCallHitsDatabase()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString,
            new Dictionary<string, string> { ["Caching:QuotesListEnabled"] = "false" });
        await Seed(factory, "First");
        var client = factory.CreateAnonymousClient();
        var metrics = Metrics(factory);
        metrics.Reset();

        for (var i = 0; i < 3; i++)
            Assert.Equal(["First"], await GetTexts(client));

        Assert.Equal(3, metrics.ListFactoryRuns);
        Assert.Equal(3, metrics.DbCommands);   // one SELECT per call
    }

    [Fact]
    public async Task DevMetrics_InDevelopment_ReportsCountersAndResetZeroesThem()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);   // the factory runs as Development
        var client = factory.CreateAnonymousClient();
        await client.PostAsync("/dev/metrics/reset", null);
        await client.GetAsync("/api/quotes");
        await client.GetAsync("/api/quotes");

        var metrics = await client.GetFromJsonAsync<JsonElement>("/dev/metrics");
        Assert.Equal(2, metrics.GetProperty("listRequests").GetInt64());
        Assert.Equal(1, metrics.GetProperty("listFactoryRuns").GetInt64());
        Assert.Equal(0.5, metrics.GetProperty("hitRate").GetDouble());
        Assert.True(metrics.GetProperty("dbCommands").GetInt64() > 0);
        Assert.Equal(4, metrics.EnumerateObject().Count());   // only the four counters, nothing else

        var reset = await (await client.PostAsync("/dev/metrics/reset", null)).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, reset.GetProperty("listRequests").GetInt64());
        Assert.Equal(0, reset.GetProperty("dbCommands").GetInt64());

        await client.GetAsync("/api/quotes");   // the reset also emptied the cache: this is a miss again
        Assert.Equal(1, (await client.GetFromJsonAsync<JsonElement>("/dev/metrics")).GetProperty("listFactoryRuns").GetInt64());
    }
}
