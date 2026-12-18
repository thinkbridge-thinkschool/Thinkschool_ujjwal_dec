// HttpResilience.cs
using Microsoft.Extensions.Http.Resilience;
using Polly;

public static class HttpResilience
{
    public const string EntraMetadataClient = "entra-metadata";

    // The HttpClient the Entra scheme uses to download Microsoft's signing keys (JWKS).
    public static IHttpClientBuilder AddEntraMetadataClient(this IServiceCollection services)
    {
        var builder = services.AddHttpClient(EntraMetadataClient);
        builder.AddResilienceHandler("default", (pipeline, context) =>
        {
            var logger = context.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("Resilience");
            AddDefaultStrategies(pipeline, logger);
        });
        return builder;
    }

    // Order matters: the first strategy added is the outermost.
    // Timeout (10 s for the whole call, retries included) -> Retry (x3) -> Circuit breaker.
    public static void AddDefaultStrategies(ResiliencePipelineBuilder<HttpResponseMessage> pipeline, ILogger logger)
    {
        pipeline
            .AddTimeout(TimeSpan.FromSeconds(10))
            .AddRetry(new HttpRetryStrategyOptions
            {
                MaxRetryAttempts = 3,
                BackoffType = DelayBackoffType.Exponential,   // ~0.2 s, 0.4 s, 0.8 s ...
                UseJitter = true,                             // a little randomness, so clients don't retry in sync
                Delay = TimeSpan.FromMilliseconds(200),
                OnRetry = args =>
                {
                    // Never retry silently: every retry is logged with the reason.
                    logger.LogWarning("Retry {Attempt} for {Url} after {Outcome}; waiting {DelayMs} ms",
                        args.AttemptNumber + 1,
                        args.Outcome.Result?.RequestMessage?.RequestUri,
                        args.Outcome.Exception?.GetType().Name ?? $"HTTP {(int?)args.Outcome.Result?.StatusCode}",
                        (int)args.RetryDelay.TotalMilliseconds);
                    return default;
                }
            })
            .AddCircuitBreaker(new HttpCircuitBreakerStrategyOptions
            {
                FailureRatio = 0.5,                           // open when half the calls fail...
                SamplingDuration = TimeSpan.FromSeconds(30),  // ...within 30 seconds...
                MinimumThroughput = 5,                        // ...out of at least 5 calls
                BreakDuration = TimeSpan.FromSeconds(15),     // then fail fast for 15 s
                OnOpened = args =>
                {
                    logger.LogError("Circuit opened for {Seconds} s after {Outcome}",
                        args.BreakDuration.TotalSeconds,
                        args.Outcome.Exception?.GetType().Name ?? $"HTTP {(int?)args.Outcome.Result?.StatusCode}");
                    return default;
                }
            });
    }
}