// AuthorBioStub: Day 22 stand-in for an external "author bio" service, with a chaos switch
// so the QuotesApi resilience pipeline (retry, breaker, timeout, bulkhead) can be demonstrated.
//   GET  /bio/{author}  -> { author, bio }   (or 500 / a delay, depending on chaos mode)
//   POST /chaos         <- { "mode": "ok" | "fail" | "slow", "delayMs": 3000 }
//   GET  /chaos         -> current mode
using System.Diagnostics;

var builder = WebApplication.CreateBuilder(args);
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss.fff "; });
builder.Services.AddSingleton<ChaosState>();
var app = builder.Build();

// One line per request, so you can see exactly when (and whether) calls reach the stub.
// A request that never shows up here was stopped by the caller's circuit breaker or bulkhead.
app.Use(async (ctx, next) =>
{
    var chaos = ctx.RequestServices.GetRequiredService<ChaosState>().Current;
    var sw = Stopwatch.StartNew();
    try
    {
        await next();
        app.Logger.LogInformation("{Method} {Path} -> {Status} in {ElapsedMs} ms (chaos: {Mode})",
            ctx.Request.Method, ctx.Request.Path, ctx.Response.StatusCode, sw.ElapsedMilliseconds, chaos.Mode);
    }
    catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested)
    {
        app.Logger.LogInformation("{Method} {Path} -> caller gave up after {ElapsedMs} ms (chaos: {Mode})",
            ctx.Request.Method, ctx.Request.Path, sw.ElapsedMilliseconds, chaos.Mode);
    }
});

app.MapGet("/bio/{author}", async (string author, ChaosState state, CancellationToken ct) =>
{
    var chaos = state.Current;
    if (chaos.Mode == ChaosState.Fail)
        return Results.Problem(statusCode: 500, title: "Chaos mode: fail");
    if (chaos.Mode == ChaosState.Slow)
        await Task.Delay(chaos.DelayMs, ct);   // stops early if the caller hangs up

    return Results.Ok(new { author, bio = $"{author} is a much-quoted author. (Served by AuthorBioStub.)" });
});

app.MapGet("/chaos", (ChaosState state) => Results.Ok(state.Current));

app.MapPost("/chaos", (ChaosRequest req, ChaosState state) =>
{
    var mode = (req.Mode ?? "").Trim().ToLowerInvariant();
    var delayMs = req.DelayMs ?? 3000;
    var errors = new Dictionary<string, string[]>();
    if (mode is not (ChaosState.Ok or ChaosState.Fail or ChaosState.Slow))
        errors["mode"] = ["mode must be ok, fail or slow."];
    if (delayMs is < 0 or > 60_000)
        errors["delayMs"] = ["delayMs must be between 0 and 60000."];
    if (errors.Count > 0) return Results.ValidationProblem(errors);

    var current = state.Set(mode, delayMs);
    app.Logger.LogWarning("Chaos mode set to {Mode} (delayMs {DelayMs})", current.Mode, current.DelayMs);
    return Results.Ok(current);
});

app.Run();

public record ChaosRequest(string? Mode, int? DelayMs);
public record ChaosSettings(string Mode, int DelayMs);

public sealed class ChaosState
{
    public const string Ok = "ok", Fail = "fail", Slow = "slow";
    private volatile ChaosSettings _current = new(Ok, 3000);

    public ChaosSettings Current => _current;
    public ChaosSettings Set(string mode, int delayMs) => _current = new ChaosSettings(mode, delayMs);
}
