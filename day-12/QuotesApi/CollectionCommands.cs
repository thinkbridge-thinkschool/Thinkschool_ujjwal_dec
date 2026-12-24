// CollectionCommands.cs
// COMMAND side: writes go through the Collection aggregate, which enforces the rules.
using MediatR;

public enum AddItemStatus { Added, CollectionNotFound, QuoteNotFound }
public record AddItemResult(AddItemStatus Status, CollectionResponse? Collection = null);

// OwnerId: the caller (JWT "sub"). Someone else's collection is reported as not found.
public record AddItemToCollectionCommand(int CollectionId, int QuoteId, string OwnerId) : IRequest<AddItemResult>;

public class AddItemToCollectionHandler(ICollectionRepository collections, IQuoteRepository quotes, IClock clock)
    : IRequestHandler<AddItemToCollectionCommand, AddItemResult>
{
    public async Task<AddItemResult> Handle(AddItemToCollectionCommand cmd, CancellationToken ct)
    {
        if (await collections.GetByIdAsync(cmd.CollectionId, ct) is not { } collection
            || !collection.IsOwnedBy(cmd.OwnerId))
            return new(AddItemStatus.CollectionNotFound);

        if (await quotes.GetByIdAsync(cmd.QuoteId, ct) is null)
            return new(AddItemStatus.QuoteNotFound);

        collection.AddItem(cmd.QuoteId, clock.UtcNow.UtcDateTime);   // duplicate / max 50 -> DomainException -> 400
        await collections.UpdateAsync(collection, ct);
        return new(AddItemStatus.Added, CollectionResponse.From(collection));
    }
}