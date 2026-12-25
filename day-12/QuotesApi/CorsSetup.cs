// CorsSetup.cs
// Browsers on another origin (the Static Web App) may call the API only if CORS says so.
// The allowed origins come from configuration, never from code:
//   Cors:AllowedOrigins = "https://a.example,https://b.example"   (Container App env var Cors__AllowedOrigins)
// Empty or missing (local dev through the Angular proxy, tests) = no cross-origin access at all:
// the API sends no Access-Control-Allow-* headers, so a browser on any other origin is blocked.
// Not a secret: an origin is a public URL.
public static class CorsSetup
{
    public const string SectionKey = "Cors:AllowedOrigins";

    // Exactly what the frontend uses: no PUT/PATCH, no custom headers, no cookies.
    public static readonly string[] Methods = ["GET", "POST", "DELETE"];
    public static readonly string[] Headers = ["Authorization", "Content-Type"];

    public static string[] ParseOrigins(string? value) =>
        (value ?? "")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(o => o.TrimEnd('/'))   // "https://x.net/" and "https://x.net" are the same origin
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

    public static IServiceCollection AddConfiguredCors(this IServiceCollection services, IConfiguration config)
    {
        var origins = ParseOrigins(config[SectionKey]);
        services.AddCors(o => o.AddDefaultPolicy(p =>
        {
            if (origins.Length == 0) return;   // no origins = a policy that allows nothing
            p.WithOrigins(origins)
             .WithMethods(Methods)
             .WithHeaders(Headers)
             .SetPreflightMaxAge(TimeSpan.FromHours(1));   // one OPTIONS per hour per URL, not per call
            // No AllowCredentials: the app sends a Bearer header, not cookies.
        }));
        return services;
    }
}
