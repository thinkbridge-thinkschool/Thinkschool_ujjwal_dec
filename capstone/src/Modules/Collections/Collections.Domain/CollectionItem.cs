using SharedKernel;

namespace Collections.Domain;

/// <summary>
/// One quote in a collection. An entity inside the aggregate whose identity is local: the quote id is unique
/// within its collection (invariant 2), so it is the key. Created and removed only by Collection.
/// </summary>
public sealed class CollectionItem : Entity<Guid>
{
    public Guid QuoteId => Id;
    public DateTime AddedAtUtc { get; private set; }

    private CollectionItem() { }   // for EF Core

    internal CollectionItem(Guid quoteId, DateTime addedAtUtc) : base(quoteId) => AddedAtUtc = addedAtUtc;
}
