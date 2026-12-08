// QuoteEndpoints.cs
public static class QuoteEndpoints
{
    public static IEndpointRouteBuilder MapQuoteEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/quotes");

        group.MapGet("/", async (IQuoteRepository repo, CancellationToken ct, int page = 1, int size = 10) =>
        {
            var errors = new Dictionary<string, string[]>();
            if (page < 1) errors["page"] = ["page must be 1 or greater."];
            if (size is < 1 or > 100) errors["size"] = ["size must be between 1 and 100."];
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            return Results.Ok(await repo.GetPageAsync(page, size, ct));
        });

        group.MapPost("/", async (CreateQuoteRequest req, IQuoteRepository repo, IClock clock, CancellationToken ct) =>
        {
            var (quote, error) = Quote.Create(req.Author, req.Text, clock.UtcNow.UtcDateTime);
            if (error is not null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { [error.Field] = [error.Message] });

            await repo.AddAsync(quote!, ct);
            return Results.Created($"/api/quotes/{quote!.Id}", quote);
        }).RequireAuthorization();

        group.MapGet("/{id:int}", async (int id, IQuoteRepository repo, CancellationToken ct) =>
            await repo.GetByIdAsync(id, ct) is { } quote ? Results.Ok(quote) : Results.NotFound());

        // Soft delete. The query filter hides deleted quotes, so a second DELETE gets 404.
        group.MapDelete("/{id:int}", async (int id, IQuoteRepository repo, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } quote) return Results.NotFound();
            quote.Delete();
            await repo.UpdateAsync(quote, ct);
            return Results.NoContent();
        }).RequireAuthorization();

        return app;
    }
}