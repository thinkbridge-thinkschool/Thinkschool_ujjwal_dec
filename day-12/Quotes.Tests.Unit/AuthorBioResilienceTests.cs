// AuthorBioResilienceTests.cs
// Day 22: the real AddAuthorBioClient registration (bulkhead -> total timeout -> retry -> breaker -> attempt timeout)
// over a fake HttpMessageHandler. No network. Breaker tests move time with FakeTimeProvider.
using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Testing;
using Microsoft.Extensions.Time.Testing;
using Polly.CircuitBreaker;

public class AuthorBioResilienceTests
{
    // Counts calls and answers with whatever the current Respond function returns.
    private sealed class FakeBioHandler : HttpMessageHandler
    {
        private int _calls;
        public int Calls => Volatile.Read(ref _calls);
        public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> Respond { get; set; } = (_, _) => Task.FromResult(Ok());

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref _calls);
            return Respond(request, ct);
        }

        public static HttpResponseMessage Ok() =>
            new(HttpStatusCode.OK) { Content = JsonContent.Create(new { author = "Ada", bio = "Ada wrote things." }) };
        public static HttpResponseMessage Status(HttpStatusCode status) => new(status);
    }

    private sealed record Sut(ServiceProvider Provider, FakeBioHandler Handler)
    {
        public AuthorBioClient Client => Provider.GetRequiredService<AuthorBioClient>();
        public AuthorBioMetrics Metrics => Provider.GetRequiredService<AuthorBioMetrics>();
        public CircuitState State => Metrics.BreakerState.CircuitState;
        public HttpClient RawClient => Provider.GetRequiredService<IHttpClientFactory>().CreateClient(nameof(AuthorBioClient));
        public IEnumerable<string> Logs => Provider.GetFakeLogCollector().GetSnapshot()
            .Where(r => r.Category == AuthorBioResilience.LogCategory).Select(r => r.Message);
    }

    // Fast, deterministic defaults; each test overrides what it is about.
    // The breaker is effectively off (minimum throughput 1000) unless a test turns it on.
    private static Sut Build(Dictionary<string, string?>? overrides = null, TimeProvider? time = null)
    {
        var settings = new Dictionary<string, string?>
        {
            ["AuthorBio:BaseUrl"] = "http://bio.test",
            ["Resilience:AuthorBio:MaxRetryAttempts"] = "3",
            ["Resilience:AuthorBio:RetryBaseDelay"] = "00:00:00",
            ["Resilience:AuthorBio:RetryUseJitter"] = "false",
            ["Resilience:AuthorBio:AttemptTimeout"] = "00:00:10",
            ["Resilience:AuthorBio:TotalTimeout"] = "00:00:30",
            ["Resilience:AuthorBio:BreakerMinimumThroughput"] = "1000",
            ["Resilience:AuthorBio:BreakerFailureRatio"] = "0.5",
            ["Resilience:AuthorBio:BreakerSamplingDuration"] = "00:00:10",
            ["Resilience:AuthorBio:BreakerBreakDuration"] = "00:00:15",
        };
        foreach (var (k, v) in overrides ?? []) settings[k] = v;

        var handler = new FakeBioHandler();
        var services = new ServiceCollection();
        services.AddSingleton<IConfiguration>(new ConfigurationBuilder().AddInMemoryCollection(settings).Build());
        services.AddFakeLogging();
        if (time is not null) services.AddSingleton(time);
        services.AddAuthorBioClient();
        services.AddHttpClient<AuthorBioClient>().ConfigurePrimaryHttpMessageHandler(() => handler);
        return new Sut(services.BuildServiceProvider(), handler);
    }

    // ---------- retry ----------

    [Fact]
    public async Task Get_TwoFailuresThenSuccess_RetriesAndSucceeds()
    {
        var sut = Build();
        sut.Handler.Respond = (_, _) => Task.FromResult(sut.Handler.Calls <= 2 ? FakeBioHandler.Status(HttpStatusCode.InternalServerError) : FakeBioHandler.Ok());

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.Ok);
        result.Bio!.Bio.Should().Be("Ada wrote things.");
        sut.Handler.Calls.Should().Be(3);
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { calls = 1L, retries = 2L });
        sut.Logs.Should().Contain(m => m.Contains("AuthorBio retry 1 of 3") && m.Contains("HTTP 500"));
    }

    [Fact]
    public async Task Get_AlwaysFailing_RetriesConfiguredTimesThenDownstreamFailed()
    {
        var sut = Build(new() { ["Resilience:AuthorBio:MaxRetryAttempts"] = "2" });
        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Status(HttpStatusCode.ServiceUnavailable));

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.DownstreamFailed);
        sut.Handler.Calls.Should().Be(3);   // 1 try + 2 retries
    }

    [Fact]
    public async Task Get_MaxRetryAttemptsZero_TriesOnce()
    {
        var sut = Build(new() { ["Resilience:AuthorBio:MaxRetryAttempts"] = "0" });
        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Status(HttpStatusCode.InternalServerError));

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.DownstreamFailed);
        sut.Handler.Calls.Should().Be(1);
    }

    [Theory]
    [InlineData(HttpStatusCode.RequestTimeout)]
    [InlineData(HttpStatusCode.BadGateway)]
    public async Task Get_408Or5xx_IsRetried(HttpStatusCode status)
    {
        var sut = Build();
        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Status(status));

        await sut.Client.GetAsync("Ada", default);

        sut.Handler.Calls.Should().Be(4);
    }

    [Fact]
    public async Task Get_ConnectionFailure_IsRetriedThenDownstreamFailed()
    {
        var sut = Build();
        sut.Handler.Respond = (_, _) => throw new HttpRequestException("connection refused");

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.DownstreamFailed);
        sut.Handler.Calls.Should().Be(4);
        sut.Logs.Should().Contain(m => m.Contains("after HttpRequestException"));
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    public async Task Get_NonTransientStatus_IsNotRetried(HttpStatusCode status)
    {
        var sut = Build();
        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Status(status));

        await sut.Client.GetAsync("Ada", default);

        sut.Handler.Calls.Should().Be(1);
    }

    [Fact]
    public async Task Post_ServerError_IsNotRetried()
    {
        var sut = Build();
        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Status(HttpStatusCode.InternalServerError));

        var response = await sut.RawClient.PostAsync("bio/Ada", new StringContent("{}"));

        response.StatusCode.Should().Be(HttpStatusCode.InternalServerError);
        sut.Handler.Calls.Should().Be(1);
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { retries = 0L });
    }

    // ---------- circuit breaker ----------

    private static readonly Dictionary<string, string?> BreakerOn = new()
    {
        ["Resilience:AuthorBio:BreakerMinimumThroughput"] = "5",
        ["Resilience:AuthorBio:BreakerBreakDuration"] = "00:00:15",
    };

    // Call 1: 4 failed tries (4 samples, below the minimum of 5) -> 502.
    // Call 2: 5th failure opens the breaker; its retry meets the open breaker -> fast 503.
    private static async Task OpenBreaker(Sut sut)
    {
        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Status(HttpStatusCode.InternalServerError));
        (await sut.Client.GetAsync("Ada", default)).Outcome.Should().Be(AuthorBioOutcome.DownstreamFailed);
        (await sut.Client.GetAsync("Ada", default)).Outcome.Should().Be(AuthorBioOutcome.CircuitOpen);
        sut.State.Should().Be(CircuitState.Open);
        sut.Handler.Calls.Should().Be(5);
    }

    [Fact]
    public async Task SustainedFailures_OpenBreaker_AndLaterCallsFailFastWithoutReachingHandler()
    {
        var sut = Build(BreakerOn, new FakeTimeProvider());
        await OpenBreaker(sut);

        for (var i = 0; i < 10; i++)
            (await sut.Client.GetAsync("Ada", default)).Outcome.Should().Be(AuthorBioOutcome.CircuitOpen);

        sut.Handler.Calls.Should().Be(5);   // none of the 10 reached the downstream
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { opened = 1L, rejectedByBreaker = 11L, breakerState = "Open" });
        sut.Logs.Should().Contain(m => m.Contains("AuthorBio breaker Opened for 15 s"));
    }

    [Fact]
    public async Task AfterBreak_HalfOpens_AndOneSuccessClosesIt()
    {
        var time = new FakeTimeProvider();
        var sut = Build(BreakerOn, time);
        await OpenBreaker(sut);

        time.Advance(TimeSpan.FromSeconds(14));
        (await sut.Client.GetAsync("Ada", default)).Outcome.Should().Be(AuthorBioOutcome.CircuitOpen);   // still in the break

        sut.Handler.Respond = (_, _) => Task.FromResult(FakeBioHandler.Ok());
        time.Advance(TimeSpan.FromSeconds(2));
        var trial = await sut.Client.GetAsync("Ada", default);

        trial.Outcome.Should().Be(AuthorBioOutcome.Ok);
        sut.Handler.Calls.Should().Be(6);   // exactly one trial call
        sut.State.Should().Be(CircuitState.Closed);
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { halfOpened = 1L, closed = 1L });
        var logs = sut.Logs.ToList();
        logs.FindIndex(m => m.Contains("breaker HalfOpened")).Should().BeLessThan(logs.FindIndex(m => m.Contains("breaker Closed")));

        (await sut.Client.GetAsync("Ada", default)).Outcome.Should().Be(AuthorBioOutcome.Ok);   // back to normal
        sut.Handler.Calls.Should().Be(7);
    }

    [Fact]
    public async Task AfterBreak_HalfOpens_AndOneFailureReopensIt()
    {
        var time = new FakeTimeProvider();
        var sut = Build(BreakerOn, time);
        await OpenBreaker(sut);

        time.Advance(TimeSpan.FromSeconds(16));
        var trial = await sut.Client.GetAsync("Ada", default);   // downstream still returns 500

        trial.Outcome.Should().Be(AuthorBioOutcome.CircuitOpen);   // trial failed, breaker reopened, retry met it
        sut.Handler.Calls.Should().Be(6);                         // one trial only, no retry storm
        sut.State.Should().Be(CircuitState.Open);
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { opened = 2L, halfOpened = 1L, closed = 0L });

        (await sut.Client.GetAsync("Ada", default)).Outcome.Should().Be(AuthorBioOutcome.CircuitOpen);
        sut.Handler.Calls.Should().Be(6);
    }

    // ---------- timeouts ----------

    private static Task<HttpResponseMessage> Hang(HttpRequestMessage _, CancellationToken ct) =>
        Task.Delay(TimeSpan.FromSeconds(30), ct).ContinueWith(_ => FakeBioHandler.Ok(), ct);

    [Fact]
    public async Task SlowResponse_HitsAttemptTimeout_IsRetried_ThenTimedOut()
    {
        var sut = Build(new()
        {
            ["Resilience:AuthorBio:AttemptTimeout"] = "00:00:00.100",
            ["Resilience:AuthorBio:MaxRetryAttempts"] = "1",
        });
        sut.Handler.Respond = Hang;
        var sw = Stopwatch.StartNew();

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.TimedOut);
        sw.Elapsed.Should().BeLessThan(TimeSpan.FromSeconds(5));
        sut.Handler.Calls.Should().Be(2);
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { timeouts = 2L, retries = 1L });
        sut.Logs.Should().Contain(m => m.Contains("AuthorBio attempt timeout after 100 ms"));
    }

    [Fact]
    public async Task SlowResponses_TotalTimeoutBoundsTheWholeCall_RetriesIncluded()
    {
        var sut = Build(new()
        {
            ["Resilience:AuthorBio:AttemptTimeout"] = "00:00:00.200",
            ["Resilience:AuthorBio:TotalTimeout"] = "00:00:00.300",
            ["Resilience:AuthorBio:MaxRetryAttempts"] = "5",
        });
        sut.Handler.Respond = Hang;
        var sw = Stopwatch.StartNew();

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.TimedOut);
        sw.Elapsed.Should().BeLessThan(TimeSpan.FromSeconds(3));
        sut.Handler.Calls.Should().Be(2);   // the 2nd try was cut off by the total deadline; no 3rd
        sut.Logs.Should().Contain(m => m.Contains("AuthorBio total timeout after 300 ms"));
    }

    // ---------- bulkhead ----------

    [Fact]
    public async Task ConcurrentCallsOverBulkheadLimit_AreRejected()
    {
        var sut = Build(new()
        {
            ["Resilience:AuthorBio:BulkheadPermitLimit"] = "2",
            ["Resilience:AuthorBio:BulkheadQueueLimit"] = "1",
        });
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        sut.Handler.Respond = async (_, _) => { await gate.Task; return FakeBioHandler.Ok(); };

        // 5 at once: 2 run, 1 waits in the queue, 2 are rejected immediately.
        var calls = Enumerable.Range(0, 5).Select(_ => sut.Client.GetAsync("Ada", default)).ToList();
        await WaitUntil(() => sut.Handler.Calls == 2 && calls.Count(c => c.IsCompleted) == 2);

        calls.Where(c => c.IsCompleted).Select(c => c.Result.Outcome).Should().AllBeEquivalentTo(AuthorBioOutcome.BulkheadFull);
        gate.SetResult();
        var results = await Task.WhenAll(calls);

        results.Count(r => r.Outcome == AuthorBioOutcome.Ok).Should().Be(3);
        results.Count(r => r.Outcome == AuthorBioOutcome.BulkheadFull).Should().Be(2);
        sut.Handler.Calls.Should().Be(3);
        sut.Metrics.Snapshot().Should().BeEquivalentTo(new { rejectedByBulkhead = 2L });
    }

    private static async Task WaitUntil(Func<bool> condition)
    {
        var deadline = DateTime.UtcNow.AddSeconds(5);
        while (!condition())
        {
            if (DateTime.UtcNow > deadline) throw new TimeoutException("condition not reached within 5 s");
            await Task.Delay(10);
        }
    }

    // ---------- configuration ----------

    [Fact]
    public async Task NoBaseUrl_ReturnsNotConfigured_WithoutSending()
    {
        var sut = Build(new() { ["AuthorBio:BaseUrl"] = "" });

        var result = await sut.Client.GetAsync("Ada", default);

        result.Outcome.Should().Be(AuthorBioOutcome.NotConfigured);
        sut.Handler.Calls.Should().Be(0);
    }
}
