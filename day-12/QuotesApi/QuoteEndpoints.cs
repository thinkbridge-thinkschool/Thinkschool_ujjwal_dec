// QuoteEndpoints.cs

using System.Security.Claims;
public static class QuoteEndpoints
{
    public static IEndpointRouteBuilder MapQuoteEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/quotes");

        // Day 21: served through HybridCache (see QuoteListCache). The key holds every query parameter (page, size).
        group.MapGet("/", async (QuoteListCache cache, CancellationToken ct, int page = 1, int size = 10) =>
        {
            var errors = new Dictionary<string, string[]>();
            if (page < 1) errors["page"] = ["page must be 1 or greater."];
            if (size is < 1 or > 100) errors["size"] = ["size must be between 1 and 100."];
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            return Results.Ok(await cache.GetPageAsync(page, size, ct));
        });

        group.MapPost("/", async (CreateQuoteRequest req, IQuoteRepository repo, IClock clock, ClaimsPrincipal user, QuoteCreatedQueue queue, CancellationToken ct) =>
        {
            var now = clock.UtcNow.UtcDateTime;
            var owner = user.FindFirstValue("sub") ?? "";
            var (_, error) = Quote.Create(req.Author, req.Text, now, owner);
            if (error is not null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { [error.Field] = [error.Message] });

            // Day 20: quote + outbox row in one transaction. No Service Bus call here any more:
            // OutboxRelay publishes the row, so a broker outage can't lose the event or fail the request.
            var quote = await repo.AddWithOutboxAsync(() => Quote.Create(req.Author, req.Text, now, owner).Quote!, now, ct);
            await queue.EnqueueAsync(quote.Id, ct);   // Day 18 in-process queue, after commit
            return Results.Created($"/api/quotes/{quote.Id}", quote);
        }).RequireAuthorization("can-edit-quotes");

        // Live (not soft-deleted) quotes. "count" can't match {id:int}, so the routes don't clash.
        group.MapGet("/count", async (IQuoteRepository repo, CancellationToken ct) =>
            Results.Ok(new { count = await repo.CountAsync(ct) }));

        group.MapGet("/{id:int}", async (int id, IQuoteRepository repo, CancellationToken ct) =>
            await repo.GetByIdAsync(id, ct) is { } quote ? Results.Ok(quote) : Results.NotFound());

        // Soft delete. The query filter hides deleted quotes, so a second DELETE gets 404.
        group.MapDelete("/{id:int}", async (int id, IQuoteRepository repo, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } quote) return Results.NotFound();
            quote.Delete();
            await repo.UpdateAsync(quote, ct);
            return Results.NoContent();
        }).RequireAuthorization("can-edit-quotes", "can-delete-own-quote");

        return app;
    }
}