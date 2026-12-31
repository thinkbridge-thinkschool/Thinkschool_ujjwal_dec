// DevMetrics.cs
// Day 21: counters that make the cache's effect measurable. The counters are cheap (one Interlocked add)
// and always on, so tests can read them; the /dev/metrics endpoints are mapped in Development only.
using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

public sealed class CacheMetrics
{
    private long _dbCommands, _listRequests, _listFactoryRuns;

    public long DbCommands => Interlocked.Read(ref _dbCommands);
    public long ListRequests => Interlocked.Read(ref _listRequests);
    /// <summary>List loads from the database: cache misses, or every request when the cache is off.</summary>
    public long ListFactoryRuns => Interlocked.Read(ref _listFactoryRuns);

    public void DbCommand() => Interlocked.Increment(ref _dbCommands);
    public void ListRequest() => Interlocked.Increment(ref _listRequests);
    public void ListFactoryRun() => Interlocked.Increment(ref _listFactoryRuns);

    public void Reset()
    {
        Interlocked.Exchange(ref _dbCommands, 0);
        Interlocked.Exchange(ref _listRequests, 0);
        Interlocked.Exchange(ref _listFactoryRuns, 0);
    }

    public object Snapshot()
    {
        long requests = ListRequests, runs = ListFactoryRuns;
        var hitRate = requests == 0 ? 0 : Math.Max(0, 1 - (double)runs / requests);
        return new { dbCommands = DbCommands, listRequests = requests, listFactoryRuns = runs, hitRate = Math.Round(hitRate, 4) };
    }
}

// Counts every command EF Core sends to SQL Server (queries, inserts, updates, migrations' checks).
public sealed class DbCommandCounter(CacheMetrics metrics) : DbCommandInterceptor
{
    public override InterceptionResult<DbDataReader> ReaderExecuting(DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result)
    { metrics.DbCommand(); return result; }

    public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
    { metrics.DbCommand(); return ValueTask.FromResult(result); }

    public override InterceptionResult<int> NonQueryExecuting(DbCommand command, CommandEventData eventData, InterceptionResult<int> result)
    { metrics.DbCommand(); return result; }

    public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    { metrics.DbCommand(); return ValueTask.FromResult(result); }

    public override InterceptionResult<object> ScalarExecuting(DbCommand command, CommandEventData eventData, InterceptionResult<object> result)
    { metrics.DbCommand(); return result; }

    public override ValueTask<InterceptionResult<object>> ScalarExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<object> result, CancellationToken cancellationToken = default)
    { metrics.DbCommand(); return ValueTask.FromResult(result); }
}

public static class DevMetricsEndpoints
{
    // Call only when app.Environment.IsDevelopment(). Output is counters only: no config, no secrets.
    public static IEndpointRouteBuilder MapDevMetrics(this IEndpointRouteBuilder app)
    {
        app.MapGet("/dev/metrics", (CacheMetrics metrics) => Results.Ok(metrics.Snapshot()));

        app.MapPost("/dev/metrics/reset", async (CacheMetrics metrics, QuoteListCache cache) =>
        {
            await cache.InvalidateAsync();   // start the next run from an empty "quotes" cache
            metrics.Reset();
            return Results.Ok(metrics.Snapshot());
        });

        return app;
    }
}
