// AuthorBioResilience.cs
// Day 22: the Polly v8 pipeline around the outbound call to the author bio service.
//
// Outer -> inner (the first strategy added is the outermost):
//   bulkhead -> total timeout -> retry (GET/HEAD only) -> circuit breaker -> attempt timeout -> HTTP
//
// - Bulkhead outermost: a call rejected for lack of capacity costs nothing (no timers, no retries, no
//   breaker sample), and the limit covers a whole logical call, retries and backoff included.
// - Total timeout next: one deadline for the caller, however many retries happen underneath.
// - Retry outside the breaker: every attempt is a breaker sample, and once the breaker opens, the next
//   attempt gets BrokenCircuitException, which retry does not handle, so the call fails fast.
// - Attempt timeout innermost: each try is bounded on its own, and a timed-out try counts as a
//   breaker failure and is retried like any other transient failure.
using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Threading.RateLimiting;
using Microsoft.Extensions.Http.Resilience;
using Microsoft.Extensions.Options;
using Polly;
using Polly.CircuitBreaker;
using Polly.RateLimiting;
using Polly.Timeout;

public sealed class AuthorBioResilienceOptions
{
    public const string SectionName = "Resilience:AuthorBio";

    [Range(1, 1000)] public int BulkheadPermitLimit { get; set; } = 10;
    [Range(0, 1000)] public int BulkheadQueueLimit { get; set; } = 2;
    public TimeSpan TotalTimeout { get; set; } = TimeSpan.FromSeconds(5);
    /// <summary>Retries after the first try: 3 means up to 4 tries in total; 0 turns retry off.</summary>
    [Range(0, 10)] public int MaxRetryAttempts { get; set; } = 3;
    public TimeSpan RetryBaseDelay { get; set; } = TimeSpan.FromMilliseconds(200);
    public bool RetryUseJitter { get; set; } = true;
    [Range(0.01, 1.0)] public double BreakerFailureRatio { get; set; } = 0.5;
    [Range(2, 10_000)] public int BreakerMinimumThroughput { get; set; } = 5;
    public TimeSpan BreakerSamplingDuration { get; set; } = TimeSpan.FromSeconds(10);
    public TimeSpan BreakerBreakDuration { get; set; } = TimeSpan.FromSeconds(15);
    public TimeSpan AttemptTimeout { get; set; } = TimeSpan.FromSeconds(1);
}

// Counters for /dev/resilience. Plain Interlocked adds: cheap enough to keep on everywhere.
public sealed class AuthorBioMetrics
{
    private long _calls, _retries, _opened, _halfOpened, _closed, _rejectedByBreaker, _rejectedByBulkhead, _timeouts;

    /// <summary>Attached to the pipeline's circuit breaker; reads its live state.</summary>
    public CircuitBreakerStateProvider BreakerState { get; } = new();

    public void Call() => Interlocked.Increment(ref _calls);
    public void Retry() => Interlocked.Increment(ref _retries);
    public void Opened() => Interlocked.Increment(ref _opened);
    public void HalfOpened() => Interlocked.Increment(ref _halfOpened);
    public void Closed() => Interlocked.Increment(ref _closed);
    public void RejectedByBreaker() => Interlocked.Increment(ref _rejectedByBreaker);
    public void RejectedByBulkhead() => Interlocked.Increment(ref _rejectedByBulkhead);
    public void Timeout() => Interlocked.Increment(ref _timeouts);

    public object Snapshot() => new
    {
        breakerState = BreakerState.CircuitState.ToString(),
        calls = Interlocked.Read(ref _calls),
        retries = Interlocked.Read(ref _retries),
        opened = Interlocked.Read(ref _opened),
        halfOpened = Interlocked.Read(ref _halfOpened),
        closed = Interlocked.Read(ref _closed),
        rejectedByBreaker = Interlocked.Read(ref _rejectedByBreaker),
        rejectedByBulkhead = Interlocked.Read(ref _rejectedByBulkhead),
        timeouts = Interlocked.Read(ref _timeouts),   // attempt and total timeouts
    };
}

public static class AuthorBioResilience
{
    public const string PipelineName = "author-bio";
    public const string LogCategory = "AuthorBioResilience";

    public static IServiceCollection AddAuthorBioClient(this IServiceCollection services)
    {
        services.AddOptions<AuthorBioResilienceOptions>()
            .BindConfiguration(AuthorBioResilienceOptions.SectionName)
            .ValidateDataAnnotations()
            .Validate(o => o.AttemptTimeout >= TimeSpan.FromMilliseconds(10) && o.TotalTimeout >= TimeSpan.FromMilliseconds(10),
                "Resilience:AuthorBio timeouts must be at least 10 ms.")
            .Validate(o => o.AttemptTimeout <= o.TotalTimeout,
                "Resilience:AuthorBio:AttemptTimeout must not be longer than TotalTimeout.")
            .Validate(o => o.BreakerBreakDuration >= TimeSpan.FromMilliseconds(500) && o.BreakerSamplingDuration >= TimeSpan.FromMilliseconds(500),
                "Resilience:AuthorBio breaker durations must be at least 500 ms (a Polly minimum).")
            .ValidateOnStart();
        services.AddSingleton<AuthorBioMetrics>();

        services.AddHttpClient<AuthorBioClient>((sp, http) =>
            {
                // Base URL only where a bio service exists (appsettings.Development.json today).
                // Without it the client answers "not configured" and never sends anything.
                if (sp.GetRequiredService<IConfiguration>()["AuthorBio:BaseUrl"] is { Length: > 0 } url)
                    http.BaseAddress = new Uri(url);
                // The pipeline's total timeout is the deadline; HttpClient's own 100 s timeout would only
                // turn a pipeline timeout into a different exception type.
                http.Timeout = System.Threading.Timeout.InfiniteTimeSpan;
            })
            .AddResilienceHandler(PipelineName, (pipeline, context) =>
            {
                var sp = context.ServiceProvider;
                Configure(pipeline,
                    sp.GetRequiredService<IOptions<AuthorBioResilienceOptions>>().Value,
                    sp.GetRequiredService<AuthorBioMetrics>(),
                    sp.GetRequiredService<ILoggerFactory>().CreateLogger(LogCategory),
                    sp.GetService<TimeProvider>());   // tests register a FakeTimeProvider; the app uses the real clock
            });

        return services;
    }

    public static void Configure(ResiliencePipelineBuilder<HttpResponseMessage> pipeline, AuthorBioResilienceOptions o,
        AuthorBioMetrics metrics, ILogger log, TimeProvider? timeProvider = null)
    {
        if (timeProvider is not null) pipeline.TimeProvider = timeProvider;

        pipeline
            // 1. Bulkhead: at most N calls in flight, a small queue, everything else rejected at once.
            .AddRateLimiter(new RateLimiterStrategyOptions
            {
                Name = "bulkhead",
                DefaultRateLimiterOptions = new ConcurrencyLimiterOptions
                {
                    PermitLimit = o.BulkheadPermitLimit,
                    QueueLimit = o.BulkheadQueueLimit,
                    QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                },
                OnRejected = _ =>
                {
                    metrics.RejectedByBulkhead();
                    log.LogWarning("AuthorBio bulkhead full ({Permits} in flight, {Queue} queued): call rejected",
                        o.BulkheadPermitLimit, o.BulkheadQueueLimit);
                    return default;
                },
            })
            // 2. Total timeout: the whole call, retries and backoff included.
            .AddTimeout(new HttpTimeoutStrategyOptions
            {
                Name = "total-timeout",
                Timeout = o.TotalTimeout,
                OnTimeout = args =>
                {
                    metrics.Timeout();
                    log.LogWarning("AuthorBio total timeout after {TimeoutMs} ms (retries included)", (int)args.Timeout.TotalMilliseconds);
                    return default;
                },
            });

        // 3. Retry: idempotent requests only, on transient failures, exponential backoff with jitter.
        // Polly's minimum is 1 retry, so 0 in config means "leave the strategy out" instead of a startup error.
        if (o.MaxRetryAttempts > 0)
            pipeline.AddRetry(new HttpRetryStrategyOptions
            {
                Name = "retry",
                MaxRetryAttempts = o.MaxRetryAttempts,
                BackoffType = DelayBackoffType.Exponential,   // base, 2x base, 4x base ...
                UseJitter = o.RetryUseJitter,
                Delay = o.RetryBaseDelay,
                ShouldHandle = args => ValueTask.FromResult(IsIdempotent(args.Context) && IsTransient(args.Outcome)),
                OnRetry = args =>
                {
                    metrics.Retry();
                    log.LogWarning("AuthorBio retry {Attempt} of {MaxRetries} in {DelayMs} ms after {Reason}",
                        args.AttemptNumber + 1, o.MaxRetryAttempts, (int)args.RetryDelay.TotalMilliseconds, Reason(args.Outcome));
                    return default;
                },
            });

        pipeline
            // 4. Circuit breaker: every attempt (any method) is a sample.
            .AddCircuitBreaker(new HttpCircuitBreakerStrategyOptions
            {
                Name = "circuit-breaker",
                FailureRatio = o.BreakerFailureRatio,
                MinimumThroughput = o.BreakerMinimumThroughput,
                SamplingDuration = o.BreakerSamplingDuration,
                BreakDuration = o.BreakerBreakDuration,
                ShouldHandle = args => ValueTask.FromResult(IsTransient(args.Outcome)),
                StateProvider = metrics.BreakerState,
                OnOpened = args =>
                {
                    metrics.Opened();
                    log.LogError("AuthorBio breaker Opened for {BreakSeconds} s after {Reason}",
                        args.BreakDuration.TotalSeconds, Reason(args.Outcome));
                    return default;
                },
                OnHalfOpened = _ =>
                {
                    metrics.HalfOpened();
                    log.LogWarning("AuthorBio breaker HalfOpened: letting one trial call through");
                    return default;
                },
                OnClosed = args =>
                {
                    metrics.Closed();
                    log.LogInformation("AuthorBio breaker Closed after {Reason}", Reason(args.Outcome));
                    return default;
                },
            })
            // 5. Attempt timeout: one try.
            .AddTimeout(new HttpTimeoutStrategyOptions
            {
                Name = "attempt-timeout",
                Timeout = o.AttemptTimeout,
                OnTimeout = args =>
                {
                    metrics.Timeout();
                    log.LogWarning("AuthorBio attempt timeout after {TimeoutMs} ms", (int)args.Timeout.TotalMilliseconds);
                    return default;
                },
            });
    }

    // Only GET and HEAD are retried: repeating a POST could create something twice.
    private static bool IsIdempotent(ResilienceContext context) =>
        context.GetRequestMessage()?.Method is { } m && (m == HttpMethod.Get || m == HttpMethod.Head);

    // 5xx, 408, connection failures and attempt timeouts. Not 429, not 4xx, not the caller's own cancellation.
    private static bool IsTransient(Outcome<HttpResponseMessage> outcome) => outcome switch
    {
        { Exception: HttpRequestException or TimeoutRejectedException } => true,
        { Result: { } r } => (int)r.StatusCode >= 500 || r.StatusCode == HttpStatusCode.RequestTimeout,
        _ => false,
    };

    // For logs: the status code or the exception TYPE, never the exception message.
    private static string Reason(Outcome<HttpResponseMessage> outcome) =>
        outcome.Exception?.GetType().Name ?? $"HTTP {(int?)outcome.Result?.StatusCode}";

    // Development only: call from Program.cs inside IsDevelopment(). Counters and state only, no config values.
    public static IEndpointRouteBuilder MapDevResilience(this IEndpointRouteBuilder app)
    {
        app.MapGet("/dev/resilience", (AuthorBioMetrics metrics) => Results.Ok(metrics.Snapshot()));
        return app;
    }
}
