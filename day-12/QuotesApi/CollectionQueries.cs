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

public record GetCollectionViewQuery(int CollectionId) : IRequest<CollectionView?>;

public class GetCollectionViewHandler(QuoteDbContext db) : IRequestHandler<GetCollectionViewQuery, CollectionView?>
{
    public Task<CollectionView?> Handle(GetCollectionViewQuery query, CancellationToken ct) =>
        db.Collections
            .AsNoTracking()
            .Where(c => c.Id == query.CollectionId)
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