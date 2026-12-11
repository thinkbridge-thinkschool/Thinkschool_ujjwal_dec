// CollectionEndpoints.cs
using Microsoft.EntityFrameworkCore;

public static class CollectionEndpoints
{
    public static IEndpointRouteBuilder MapCollectionEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/collections").AddEndpointFilter(MapDomainErrors);

        group.MapPost("/", async (CreateCollectionRequest req, ICollectionRepository repo, CancellationToken ct) =>
        {
            var collection = new Collection(req.Name ?? "", req.OwnerId ?? "");
            await repo.AddAsync(collection, ct);
            return Results.Created($"/api/collections/{collection.Id}", CollectionResponse.From(collection));
        }).RequireAuthorization("can-edit-collections");

        group.MapGet("/{id:int}", async (int id, ICollectionRepository repo, CancellationToken ct) =>
            await repo.GetByIdAsync(id, ct) is { } c ? Results.Ok(CollectionResponse.From(c)) : Results.NotFound());

        // GET /api/collections/{id}/quotes: the full quotes inside a collection.
        // SLOW ON PURPOSE (Day 5 Task 1): one query for the collection, then one more query
        // PER quote, so a collection of N quotes costs N+1 database round trips.
        group.MapGet("/{id:int}/quotes", async (int id, ICollectionRepository repo,
            IQuoteRepository quotes, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } collection) return Results.NotFound();

            var result = new List<Quote>();
            foreach (var item in collection.Items)
            {
                if (await quotes.GetByIdAsync(item.QuoteId, ct) is { } quote)   // one SQL query per item
                    result.Add(quote);
            }
            return Results.Ok(result);
        });

        group.MapPost("/{id:int}/items", async (int id, AddCollectionItemRequest req,
            ICollectionRepository repo, IQuoteRepository quotes, IClock clock, CancellationToken ct) =>
        {
            if (req.QuoteId is not { } quoteId)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["quoteId"] = ["quoteId is required."] });

            if (await repo.GetByIdAsync(id, ct) is not { } collection) return Results.NotFound();

            if (await quotes.GetByIdAsync(quoteId, ct) is null)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["quoteId"] = [$"Quote {quoteId} does not exist."] });

            collection.AddItem(req.QuoteId.Value, clock.UtcNow.UtcDateTime);
            await repo.UpdateAsync(collection, ct);
            return Results.Ok(CollectionResponse.From(collection));
        }).RequireAuthorization("can-edit-collections");

        group.MapDelete("/{id:int}/items/{quoteId:int}", async (int id, int quoteId, ICollectionRepository repo, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } collection) return Results.NotFound();
                        if (collection.Items.All(i => i.QuoteId != quoteId)) return Results.NotFound();
            collection.RemoveItem(quoteId);

            await repo.UpdateAsync(collection, ct);
            return Results.NoContent();
        }).RequireAuthorization("can-edit-collections");

        return app;
    }

    private static async ValueTask<object?> MapDomainErrors(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        try
        {
            return await next(ctx);
        }
        catch (DomainException ex)
        {
            return Results.ValidationProblem(new Dictionary<string, string[]> { [ex.Field] = [ex.Message] });
        }
        catch (DbUpdateException)   // also covers DbUpdateConcurrencyException
        {
            return Results.Problem(statusCode: StatusCodes.Status409Conflict,
                title: "The collection was changed by another request. Reload and try again.");
        }
    }
}
