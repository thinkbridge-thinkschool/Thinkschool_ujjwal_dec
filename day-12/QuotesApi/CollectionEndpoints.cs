// CollectionEndpoints.cs
using Microsoft.EntityFrameworkCore;
using MediatR;

public static class CollectionEndpoints
{
    public static IEndpointRouteBuilder MapCollectionEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/collections").AddEndpointFilter(MapDomainErrors);

                // POST /api/collections/{id}/items: command side, via MediatR. The handler owns the work;
        // the endpoint only maps HTTP in and out.
        group.MapPost("/{id:int}/items", async (int id, AddCollectionItemRequest req, IMediator mediator, CancellationToken ct) =>
        {
            if (req.QuoteId is not { } quoteId)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["quoteId"] = ["quoteId is required."] });

            var result = await mediator.Send(new AddItemToCollectionCommand(id, quoteId), ct);
            return result.Status switch
            {
                AddItemStatus.CollectionNotFound => Results.NotFound(),
                AddItemStatus.QuoteNotFound => Results.ValidationProblem(
                    new Dictionary<string, string[]> { ["quoteId"] = [$"Quote {quoteId} does not exist."] }),
                _ => Results.Ok(result.Collection),
            };
        }).RequireAuthorization("can-edit-collections");

        group.MapPost("/", async (CreateCollectionRequest req, ICollectionRepository repo, CancellationToken ct) =>
        {
            var collection = new Collection(req.Name ?? "", req.OwnerId ?? "");
            await repo.AddAsync(collection, ct);
            return Results.Created($"/api/collections/{collection.Id}", CollectionResponse.From(collection));
        }).RequireAuthorization("can-edit-collections");

        group.MapGet("/{id:int}", async (int id, ICollectionRepository repo, CancellationToken ct) =>
            await repo.GetByIdAsync(id, ct) is { } c ? Results.Ok(CollectionResponse.From(c)) : Results.NotFound());

                // GET /api/collections/{id}/quotes: the full quotes inside a collection.
        // Two queries in total, however big the collection: one for the collection, one for all its quotes.
        group.MapGet("/{id:int}/quotes", async (int id, ICollectionRepository repo,
            IQuoteRepository quotes, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } collection) return Results.NotFound();

            var ids = collection.Items.Select(i => i.QuoteId).ToList();
            var byId = (await quotes.GetByIdsAsync(ids, ct)).ToDictionary(q => q.Id);

            // Keep the collection's order; skip quotes that were soft-deleted since they were added.
            var result = ids.Where(byId.ContainsKey).Select(qid => byId[qid]).ToList();
            return Results.Ok(result);
        });

        // GET /api/collections/{id}/view: read model for the collection screen (query side, via MediatR).
        group.MapGet("/{id:int}/view", async (int id, IMediator mediator, CancellationToken ct) =>
            await mediator.Send(new GetCollectionViewQuery(id), ct) is { } view ? Results.Ok(view) : Results.NotFound());

                // GET /api/collections/{id}/view-dapper: same read model, Dapper instead of EF (for comparison).
        group.MapGet("/{id:int}/view-dapper", async (int id, IMediator mediator, CancellationToken ct) =>
            await mediator.Send(new GetCollectionViewDapperQuery(id), ct) is { } view ? Results.Ok(view) : Results.NotFound());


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
