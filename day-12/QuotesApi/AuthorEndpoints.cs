using Microsoft.EntityFrameworkCore;

public record AuthorStats(string Author, int QuoteCount, string LatestQuote, DateTime LatestAt);

public static class AuthorEndpoints
{
    // Day 11 Task 2: ONE query for all authors. GroupBy + projection replaces the N+1 loop
    // (was 1 + 2 queries per author). The (Author, CreatedAt) index makes each group's
    // count and "latest quote" lookup a seek instead of a full table scan.
    public static IEndpointRouteBuilder MapAuthorEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/authors/stats", async (QuoteDbContext db, CancellationToken ct) =>
        {
            var stats = await db.Quotes
                .GroupBy(q => q.Author)
                .OrderBy(g => g.Key)
                .Select(g => new AuthorStats(
                    g.Key,
                    g.Count(),
                    g.OrderByDescending(q => q.CreatedAt).Select(q => q.Text).First(),
                    g.OrderByDescending(q => q.CreatedAt).Select(q => q.CreatedAt).First()))
                .ToListAsync(ct);

            return Results.Ok(stats);
        });

        // Day 22: bio from the external author bio service, through the resilience pipeline.
        // 200 = bio; 502 = the service kept failing after retries; 503 = we chose not to wait
        // (breaker open, bulkhead full, timeout). Problem details carry a short reason, never exception text.
        app.MapGet("/api/authors/{name}/bio", async (string name, AuthorBioClient client, CancellationToken ct) =>
        {
            var author = name.Trim();
            if (author.Length is < 1 or > Quote.MaxAuthorLength)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                    { ["name"] = [$"name must be 1-{Quote.MaxAuthorLength} characters."] });

            var result = await client.GetAsync(author, ct);
            return result.Outcome switch
            {
                AuthorBioOutcome.Ok => Results.Ok(result.Bio),
                AuthorBioOutcome.NotFound => Problem(404, "not-found", "No bio for this author."),
                AuthorBioOutcome.DownstreamFailed => Problem(502, "downstream-failed", "The author bio service failed, also after retries."),
                AuthorBioOutcome.CircuitOpen => Problem(503, "circuit-open", "The author bio service is failing; calls are paused for a short while."),
                AuthorBioOutcome.BulkheadFull => Problem(503, "bulkhead-full", "Too many author bio requests in flight; try again shortly."),
                AuthorBioOutcome.TimedOut => Problem(503, "timeout", "The author bio service did not answer in time."),
                _ => Problem(503, "not-configured", "The author bio service is not configured here."),
            };
        });

        return app;
    }

    private static IResult Problem(int status, string reason, string detail) =>
        Results.Problem(statusCode: status, detail: detail,
            extensions: new Dictionary<string, object?> { ["reason"] = reason });
}