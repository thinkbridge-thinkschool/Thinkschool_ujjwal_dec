// AuthRateLimiting.cs
// Fixed-window rate limit for the endpoints that check or create passwords (login, register),
// one bucket per client IP. Limits come from "RateLimiting:Auth" so tests can raise or lower them.
using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

public sealed class AuthRateLimitOptions
{
    public const string SectionName = "RateLimiting:Auth";

    [Range(1, int.MaxValue)] public int PermitLimit { get; set; } = 5;
    [Range(1, int.MaxValue)] public int WindowSeconds { get; set; } = 60;
}

public static class AuthRateLimiting
{
    public const string PolicyName = "auth";
    public const string RejectedDetail = "Too many attempts. Please wait and try again.";

    public static IServiceCollection AddAuthRateLimiting(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<AuthRateLimitOptions>()
            .Bind(config.GetSection(AuthRateLimitOptions.SectionName))
            .ValidateDataAnnotations()
            .ValidateOnStart();

        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

            o.AddPolicy(PolicyName, http =>
            {
                var limits = http.RequestServices.GetRequiredService<IOptions<AuthRateLimitOptions>>().Value;
                // After UseForwardedHeaders this is the real client IP, not the Container Apps proxy.
                var key = http.Connection.RemoteIpAddress?.ToString() ?? "unknown";
                return RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = limits.PermitLimit,
                    Window = TimeSpan.FromSeconds(limits.WindowSeconds),
                    QueueLimit = 0,   // no queue: over the limit means 429 at once
                    AutoReplenishment = true,
                });
            });

            o.OnRejected = async (context, ct) =>
            {
                var http = context.HttpContext;
                var window = http.RequestServices.GetRequiredService<IOptions<AuthRateLimitOptions>>().Value.WindowSeconds;
                var retryAfter = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait)
                    ? (int)Math.Ceiling(wait.TotalSeconds)
                    : window;
                http.Response.Headers.RetryAfter = Math.Max(1, retryAfter).ToString(CultureInfo.InvariantCulture);

                await http.RequestServices.GetRequiredService<IProblemDetailsService>().WriteAsync(new ProblemDetailsContext
                {
                    HttpContext = http,
                    ProblemDetails =
                    {
                        Status = StatusCodes.Status429TooManyRequests,
                        Title = "Too many requests",
                        Detail = RejectedDetail,
                    },
                });
            };
        });
        return services;
    }

    /// <summary>
    /// Behind Azure Container Apps ingress the TCP peer is the ingress proxy, which appends the real client IP
    /// to X-Forwarded-For. ForwardLimit = 1 takes only that last entry (the one the proxy wrote), so anything
    /// a client puts in the header itself is ignored. The proxy's address is not known in advance, so the
    /// default "trust only loopback" lists are cleared: see the trade-off in the comment below.
    /// </summary>
    public static IServiceCollection AddClientIpFromProxy(this IServiceCollection services)
    {
        services.Configure<ForwardedHeadersOptions>(o =>
        {
            o.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
            o.ForwardLimit = 1;
            // Trust X-Forwarded-For from whoever connects. Safe only while the app is reachable solely through
            // the ingress (true for Container Apps). If it were exposed directly, a client could send its own
            // X-Forwarded-For and pick its rate-limit bucket.
            o.KnownIPNetworks.Clear();
            o.KnownProxies.Clear();
        });
        return services;
    }
}
