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

        return app;
    }
}