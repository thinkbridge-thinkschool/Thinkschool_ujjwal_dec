// CollectionQueries.cs
// QUERY side: reads go straight from the DbContext into a screen-shaped read model.
// No aggregate, no repository, no change tracking, no rules: reading can't break anything.
using MediatR;
using Microsoft.EntityFrameworkCore;

// Read model for the collection screen: denormalized (quote text and author copied in), never saved.
public record CollectionView(int Id, string Name, IReadOnlyList<CollectionQuoteView> Quotes)
{
    public int QuoteCount => Quotes.Count;
}
public record CollectionQuoteView(int QuoteId, string Text, string Author, DateTime AddedAt);

// OwnerId: the caller (JWT "sub"). Someone else's collection reads as "not found" (null -> 404).
public record GetCollectionViewQuery(int CollectionId, string OwnerId) : IRequest<CollectionView?>;

public class GetCollectionViewHandler(QuoteDbContext db) : IRequestHandler<GetCollectionViewQuery, CollectionView?>
{
    public Task<CollectionView?> Handle(GetCollectionViewQuery query, CancellationToken ct) =>
        db.Collections
            .AsNoTracking()
            .Where(c => c.Id == query.CollectionId && c.OwnerId == query.OwnerId)
            .Select(c => new CollectionView(
                c.Id,
                c.Name,
                c.Items
                    .OrderBy(i => i.AddedAt)
                    .Join(db.Quotes, i => i.QuoteId, q => q.Id,          // soft-deleted quotes drop out (query filter)
                          (i, q) => new CollectionQuoteView(q.Id, q.Text, q.Author, i.AddedAt))
                    .ToList()))
            .FirstOrDefaultAsync(ct);
}

// GET /api/collections: the caller's collections for a picker or a list. QuoteCount counts live
// quotes only (soft-deleted ones drop out through the query filter), the same rule as the view.
public record CollectionSummary(int Id, string Name, int QuoteCount);

public record GetMyCollectionsQuery(string OwnerId) : IRequest<List<CollectionSummary>>;

public class GetMyCollectionsHandler(QuoteDbContext db) : IRequestHandler<GetMyCollectionsQuery, List<CollectionSummary>>
{
    public Task<List<CollectionSummary>> Handle(GetMyCollectionsQuery query, CancellationToken ct) =>
        db.Collections
            .AsNoTracking()
            .Where(c => c.OwnerId == query.OwnerId)
            .OrderByDescending(c => c.Id)   // newest first, like the quotes list
            .Select(c => new CollectionSummary(
                c.Id,
                c.Name,
                c.Items.Count(i => db.Quotes.Any(q => q.Id == i.QuoteId))))
            .ToListAsync(ct);
}
