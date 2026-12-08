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

        group.MapPost("/", async (CreateQuoteRequest req, IQuoteRequestValidator validator,
            IQuoteRepository repo, IClock clock, CancellationToken ct) =>
        {
            var errors = validator.Validate(req);
            if (errors.Count > 0) return Results.ValidationProblem(errors);

            var quote = await repo.AddAsync(new Quote { Author = req.Author!.Trim(), Text = req.Text!.Trim(), CreatedAt = clock.UtcNow.UtcDateTime }, ct);
            return Results.Created($"/api/quotes/{quote.Id}", quote);
        });

        group.MapGet("/{id:int}", async (int id, IQuoteRepository repo, CancellationToken ct) =>
            await repo.GetByIdAsync(id, ct) is { } quote ? Results.Ok(quote) : Results.NotFound());

        group.MapDelete("/{id:int}", async (int id, IQuoteRepository repo, CancellationToken ct) =>
            await repo.DeleteAsync(id, ct) ? Results.NoContent() : Results.NotFound());

        return app;
    }
}