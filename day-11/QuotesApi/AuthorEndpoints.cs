using Microsoft.EntityFrameworkCore;

public record AuthorStats(string Author, int QuoteCount, string LatestQuote, DateTime LatestAt);

public static class AuthorEndpoints
{
    // DELIBERATELY SLOW (Day 11 Task 1, for profiling):
    //   1. N+1: one query for the authors, then two more queries PER author.
    //   2. dbo.Quotes has no index on Author, so every per-author query scans the whole table.
    // Do not copy this pattern; Day 11 Task 2 fixes it.
    public static IEndpointRouteBuilder MapAuthorEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/authors/stats", async (QuoteDbContext db, CancellationToken ct) =>
        {
            var authors = await db.Quotes
                .Select(q => q.Author)
                .Distinct()
                .OrderBy(a => a)
                .ToListAsync(ct);                                                    // 1 query

            var result = new List<AuthorStats>();
            foreach (var author in authors)
            {
                var count = await db.Quotes.CountAsync(q => q.Author == author, ct); // +1 query per author

                var latest = await db.Quotes
                    .Where(q => q.Author == author)
                    .OrderByDescending(q => q.CreatedAt)
                    .FirstAsync(ct);                                                 // +1 query per author

                result.Add(new AuthorStats(author, count, latest.Text, latest.CreatedAt));
            }

            return Results.Ok(result);
        });

        return app;
    }
}