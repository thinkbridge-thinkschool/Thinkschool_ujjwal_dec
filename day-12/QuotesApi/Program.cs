using System.Diagnostics;
using Microsoft.EntityFrameworkCore;
using Serilog;
using Serilog.Context;
using Serilog.Formatting.Compact;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using Azure.Identity;
using Azure.Monitor.OpenTelemetry.AspNetCore;



var builder = WebApplication.CreateBuilder(args);
// Secrets come from Azure Key Vault when a vault is configured (my Mac: user-secrets; Azure: app settings).
// Tests and CI set no vault, so they never call Azure. DefaultAzureCredential uses `az login` locally
// and a managed identity once deployed: no password anywhere.
if (builder.Configuration["KeyVault:Uri"] is { Length: > 0 } vaultUri)
    builder.Configuration.AddAzureKeyVault(new Uri(vaultUri), new DefaultAzureCredential());

// Serilog is the only console logger; this removes .NET's default one so nothing is printed twice.
builder.Logging.ClearProviders();
// Serilog replaces the default logger. Levels come from the "Serilog" section of appsettings.
// Output is JSON, so every {Placeholder} becomes a searchable field.
builder.Services.AddSerilog((services, lc) => lc
    .ReadFrom.Configuration(builder.Configuration)
    .ReadFrom.Services(services)
    .Enrich.FromLogContext()
    .WriteTo.Console(new RenderedCompactJsonFormatter()),
    writeToProviders: true);   // also hand each log to other providers, e.g. Azure Monitor's
builder.Services.AddInfrastructure(builder.Configuration);
// CORS: only the origins in Cors:AllowedOrigins (the Static Web App in Azure; none locally or in tests).
builder.Services.AddConfiguredCors(builder.Configuration);

// Tracing: one trace per request, with nested spans for EF queries, outgoing HTTP calls
// and our own "QuotesApi" spans. Exported over OTLP (default: localhost:4317) to a viewer.
var otel = builder.Services.AddOpenTelemetry()
    .ConfigureResource(r => r.AddService("QuotesApi"))
    .WithTracing(t => t
        .AddSource(Telemetry.SourceName)
        .AddAspNetCoreInstrumentation()
        .AddEntityFrameworkCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddOtlpExporter());
// Production telemetry: traces, metrics and logs to Azure App Insights, only when a connection string exists.
// The value comes from the Key Vault secret "ApplicationInsights--ConnectionString", never from code.
if (builder.Configuration["ApplicationInsights:ConnectionString"] is { Length: > 0 } appInsights)
    otel.UseAzureMonitor(o => o.ConnectionString = appInsights);

// Health check: lets Docker, Azure and load balancers ask "is the app alive?"
builder.Services.AddHealthChecks();
var app = builder.Build();

// First, so logging, CORS and the rate limiter all see the real client IP (see AddClientIpFromProxy).
app.UseForwardedHeaders();

// Puts this request's TraceId on every log line written while handling it.
// Uses the OpenTelemetry trace id, so a log line can be looked up as a trace in the dashboard.
app.Use(async (ctx, next) =>
{
    using (LogContext.PushProperty("TraceId", Activity.Current?.TraceId.ToString() ?? ctx.TraceIdentifier))
        await next();
});

// One summary line per request: method, path, status code, time taken.
app.UseSerilogRequestLogging();

// Before the error handler and auth, so preflight OPTIONS is answered here and every
// response, 401 and 500 included, carries the CORS headers the browser needs to read it.
app.UseCors();

// After CORS, so a 429 carries the CORS headers and the browser app can read it.
// Only endpoints with RequireRateLimiting("auth") are limited (login, register).
app.UseRateLimiter();

app.UseExceptionHandler();   // unhandled exceptions become ProblemDetails (500)
app.UseStatusCodePages();  
app.UseAuthentication();
app.UseAuthorization();
// A client that disconnects is not a server error: log it as 499 instead of 500.
app.Use(async (ctx, next) =>
{
    try { await next(); }
    catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested)
    {
        ctx.Response.StatusCode = 499;
    }
});  // 404/405 etc. also become ProblemDetails

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
    db.Database.Migrate();

    // Test user from configuration (user-secrets in Development). Skipped if not configured.
    var seedEmail = app.Configuration["SeedUser:Email"];
    var seedPassword = app.Configuration["SeedUser:Password"];
    if (!string.IsNullOrWhiteSpace(seedEmail) && !string.IsNullOrWhiteSpace(seedPassword)
        && !db.Users.Any(u => u.Email == seedEmail.Trim().ToLowerInvariant()))
    {
        db.Users.Add(User.Create(seedEmail, seedPassword));
        db.SaveChanges();
    }
}

app.MapQuoteEndpoints();
app.MapAuthEndpoints();
app.MapCollectionEndpoints();
app.MapAuthorEndpoints();
app.MapHealthChecks("/health");
// Day 21: cache/DB counters for the load test. Never mapped outside Development.
if (app.Environment.IsDevelopment())
{
    app.MapDevMetrics();
    app.MapDevResilience();   // Day 22: breaker state and resilience counters
}
app.Run();