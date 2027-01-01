// AuthorBioEndpointTests.cs
// Day 22: GET /api/authors/{name}/bio through the real app and pipeline, with a fake downstream handler
// (no network). Checks that outcomes become the right status codes and safe problem details.
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

[Collection(SqlServerCollection.Name)]
public class AuthorBioEndpointTests(SqlServerFixture sql)
{
    private sealed class FakeBioHandler : HttpMessageHandler
    {
        private int _calls;
        public int Calls => Volatile.Read(ref _calls);
        public Func<CancellationToken, Task<HttpResponseMessage>> Respond { get; set; } =
            _ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new { author = "Ada", bio = "Ada wrote things." })
            });

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref _calls);
            return Respond(ct);
        }
    }

    // The test app with the fake downstream and fast resilience settings.
    private static WebApplicationFactory<Program> WithFakeBio(QuotesApiFactory factory, FakeBioHandler handler,
        Dictionary<string, string>? settings = null) =>
        factory.WithWebHostBuilder(b =>
        {
            b.UseSetting("AuthorBio:BaseUrl", "http://bio.test");
            b.UseSetting("Resilience:AuthorBio:RetryBaseDelay", "00:00:00");
            b.UseSetting("Resilience:AuthorBio:RetryUseJitter", "false");
            foreach (var (k, v) in settings ?? []) b.UseSetting(k, v);
            b.ConfigureTestServices(s => s.AddHttpClient<AuthorBioClient>().ConfigurePrimaryHttpMessageHandler(() => handler));
        });

    private static async Task<(HttpStatusCode Status, JsonElement Body, string Raw)> GetBio(HttpClient client)
    {
        var response = await client.GetAsync("/api/authors/Ada/bio");
        var raw = await response.Content.ReadAsStringAsync();
        return (response.StatusCode, JsonDocument.Parse(raw).RootElement, raw);
    }

    private static string Reason(JsonElement problem) => problem.GetProperty("reason").GetString()!;

    [Fact]
    public async Task GetBio_DownstreamOk_Returns200WithBio()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var handler = new FakeBioHandler();
        await using var app = WithFakeBio(factory, handler);

        var (status, body, _) = await GetBio(app.CreateClient());

        Assert.Equal(HttpStatusCode.OK, status);
        Assert.Equal("Ada", body.GetProperty("author").GetString());
        Assert.Equal("Ada wrote things.", body.GetProperty("bio").GetString());
    }

    [Fact]
    public async Task GetBio_DownstreamKeepsFailing_Returns502AfterRetries_WithoutExceptionDetails()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var handler = new FakeBioHandler { Respond = _ => throw new HttpRequestException("secret-host:1234 refused") };
        await using var app = WithFakeBio(factory, handler);

        var (status, body, raw) = await GetBio(app.CreateClient());

        Assert.Equal(HttpStatusCode.BadGateway, status);
        Assert.Equal("downstream-failed", Reason(body));
        Assert.Equal(4, handler.Calls);                      // 1 try + 3 retries (the default)
        Assert.DoesNotContain("secret-host", raw);
        Assert.DoesNotContain("Exception", raw);
    }

    [Fact]
    public async Task GetBio_SustainedFailures_OpenBreaker_Returns503CircuitOpen_WithoutCallingDownstream()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var handler = new FakeBioHandler { Respond = _ => Task.FromResult(new HttpResponseMessage(HttpStatusCode.InternalServerError)) };
        await using var app = WithFakeBio(factory, handler);
        var client = app.CreateClient();

        var first = await GetBio(client);    // 4 failures: below the minimum throughput of 5
        var second = await GetBio(client);   // 5th failure opens the breaker
        var callsWhenOpened = handler.Calls;
        var third = await GetBio(client);

        Assert.Equal(HttpStatusCode.BadGateway, first.Status);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, second.Status);
        Assert.Equal("circuit-open", Reason(second.Body));
        Assert.Equal(HttpStatusCode.ServiceUnavailable, third.Status);
        Assert.Equal(callsWhenOpened, handler.Calls);        // failed fast
    }

    [Fact]
    public async Task GetBio_SlowDownstream_Returns503Timeout()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var handler = new FakeBioHandler { Respond = async ct => { await Task.Delay(TimeSpan.FromSeconds(30), ct); return new(HttpStatusCode.OK); } };
        await using var app = WithFakeBio(factory, handler, new()
        {
            ["Resilience:AuthorBio:AttemptTimeout"] = "00:00:00.100",
            ["Resilience:AuthorBio:MaxRetryAttempts"] = "0",
        });

        var (status, body, _) = await GetBio(app.CreateClient());

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("timeout", Reason(body));
    }

    [Fact]
    public async Task GetBio_NoBaseUrl_Returns503NotConfigured()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var handler = new FakeBioHandler();
        await using var app = WithFakeBio(factory, handler, new() { ["AuthorBio:BaseUrl"] = "" });

        var (status, body, _) = await GetBio(app.CreateClient());

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("not-configured", Reason(body));
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task DevResilience_InDevelopment_ReportsBreakerStateAndCounters()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);   // runs as Development
        var handler = new FakeBioHandler();
        await using var app = WithFakeBio(factory, handler);
        var client = app.CreateClient();
        await client.GetAsync("/api/authors/Ada/bio");

        var metrics = await client.GetFromJsonAsync<JsonElement>("/dev/resilience");

        Assert.Equal("Closed", metrics.GetProperty("breakerState").GetString());
        Assert.Equal(1, metrics.GetProperty("calls").GetInt64());
        string[] expected = ["breakerState", "calls", "retries", "opened", "halfOpened", "closed",
            "rejectedByBreaker", "rejectedByBulkhead", "timeouts"];
        Assert.Equal(expected, metrics.EnumerateObject().Select(p => p.Name));
    }
}
