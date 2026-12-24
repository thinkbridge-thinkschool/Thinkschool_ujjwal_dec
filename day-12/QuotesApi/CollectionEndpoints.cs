// CollectionEndpoints.cs
using Microsoft.EntityFrameworkCore;
using MediatR;
using System.Security.Claims;

public static class CollectionEndpoints
{
    public static IEndpointRouteBuilder MapCollectionEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/collections").AddEndpointFilter(MapDomainErrors);

        // Every collection belongs to the user in the token's "sub" claim, and only that user can see
        // or change it. Someone else's collection answers 404, exactly like one that does not exist:
        // ids are sequential, so a 403 would tell anyone which ids are taken (and how many there are).

        // GET /api/collections: the caller's own collections, newest first.
        group.MapGet("/", async (ClaimsPrincipal user, IMediator mediator, CancellationToken ct) =>
            Results.Ok(await mediator.Send(new GetMyCollectionsQuery(CallerId(user)), ct)))
            .RequireAuthorization();

                // POST /api/collections/{id}/items: command side, via MediatR. The handler owns the work;
        // the endpoint only maps HTTP in and out.
        group.MapPost("/{id:int}/items", async (int id, AddCollectionItemRequest req, ClaimsPrincipal user,
            IMediator mediator, CancellationToken ct) =>
        {
            if (req.QuoteId is not { } quoteId)
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["quoteId"] = ["quoteId is required."] });

            var result = await mediator.Send(new AddItemToCollectionCommand(id, quoteId, CallerId(user)), ct);
            return result.Status switch
            {
                AddItemStatus.CollectionNotFound => Results.NotFound(),
                AddItemStatus.QuoteNotFound => Results.ValidationProblem(
                    new Dictionary<string, string[]> { ["quoteId"] = [$"Quote {quoteId} does not exist."] }),
                _ => Results.Ok(result.Collection),
            };
        }).RequireAuthorization("can-edit-collections");

        // The owner is the caller. An ownerId in the body (old clients) is accepted and ignored.
        group.MapPost("/", async (CreateCollectionRequest req, ClaimsPrincipal user, ICollectionRepository repo, CancellationToken ct) =>
        {
            var collection = new Collection(req.Name ?? "", CallerId(user));
            await repo.AddAsync(collection, ct);
            return Results.Created($"/api/collections/{collection.Id}", CollectionResponse.From(collection));
        }).RequireAuthorization("can-edit-collections");

        group.MapGet("/{id:int}", async (int id, ClaimsPrincipal user, ICollectionRepository repo, CancellationToken ct) =>
            await repo.GetByIdAsync(id, ct) is { } c && c.IsOwnedBy(CallerId(user))
                ? Results.Ok(CollectionResponse.From(c))
                : Results.NotFound())
            .RequireAuthorization();

                // GET /api/collections/{id}/quotes: the full quotes inside a collection.
        // Two queries in total, however big the collection: one for the collection, one for all its quotes.
        group.MapGet("/{id:int}/quotes", async (int id, ClaimsPrincipal user, ICollectionRepository repo,
            IQuoteRepository quotes, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } collection || !collection.IsOwnedBy(CallerId(user)))
                return Results.NotFound();

            var ids = collection.Items.Select(i => i.QuoteId).ToList();
            var byId = (await quotes.GetByIdsAsync(ids, ct)).ToDictionary(q => q.Id);

            // Keep the collection's order; skip quotes that were soft-deleted since they were added.
            var result = ids.Where(byId.ContainsKey).Select(qid => byId[qid]).ToList();
            return Results.Ok(result);
        }).RequireAuthorization();

        // GET /api/collections/{id}/view: read model for the collection screen (query side, via MediatR).
        // The owner filter is part of the query, so someone else's collection is simply not found.
        group.MapGet("/{id:int}/view", async (int id, ClaimsPrincipal user, IMediator mediator, CancellationToken ct) =>
            await mediator.Send(new GetCollectionViewQuery(id, CallerId(user)), ct) is { } view ? Results.Ok(view) : Results.NotFound())
            .RequireAuthorization();

                // GET /api/collections/{id}/view-dapper: same read model, Dapper instead of EF (for comparison).
        group.MapGet("/{id:int}/view-dapper", async (int id, ClaimsPrincipal user, IMediator mediator, CancellationToken ct) =>
            await mediator.Send(new GetCollectionViewDapperQuery(id, CallerId(user)), ct) is { } view ? Results.Ok(view) : Results.NotFound())
            .RequireAuthorization();


        group.MapDelete("/{id:int}/items/{quoteId:int}", async (int id, int quoteId, ClaimsPrincipal user,
            ICollectionRepository repo, CancellationToken ct) =>
        {
            if (await repo.GetByIdAsync(id, ct) is not { } collection || !collection.IsOwnedBy(CallerId(user)))
                return Results.NotFound();
                        if (collection.Items.All(i => i.QuoteId != quoteId)) return Results.NotFound();
            collection.RemoveItem(quoteId);

            await repo.UpdateAsync(collection, ct);
            return Results.NoContent();
        }).RequireAuthorization("can-edit-collections");

        return app;
    }

    // The caller's id: the JWT "sub" claim (inbound claim mapping is off, so it keeps its name).
    private static string CallerId(ClaimsPrincipal user) => user.FindFirstValue("sub") ?? "";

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
