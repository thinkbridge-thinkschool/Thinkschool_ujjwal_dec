// QuoteRepository.cs
using Microsoft.EntityFrameworkCore;

// Every write invalidates the cached quote lists (tag "quotes"), always AFTER the commit:
// invalidating before it would let a concurrent reader re-cache the old rows.
public class QuoteRepository(QuoteDbContext db, QuoteListCache listCache, ILogger<QuoteRepository> logger) : IQuoteRepository
{
    public async Task<IReadOnlyList<Quote>> GetPageAsync(int page, int size, CancellationToken ct) =>
        await db.Quotes.AsNoTracking()
            .OrderByDescending(q => q.Id)
            .Skip((page - 1) * size).Take(size)
            .ToListAsync(ct);

    // Tracked, so the caller can change the quote and then call UpdateAsync.
    public Task<Quote?> GetByIdAsync(int id, CancellationToken ct) =>
        db.Quotes.FirstOrDefaultAsync(q => q.Id == id, ct);

    public async Task<Quote> AddAsync(Quote quote, CancellationToken ct)
    {
        db.Quotes.Add(quote);
        await db.SaveChangesAsync(ct);
        await listCache.InvalidateAsync();
        logger.LogInformation("Created quote {QuoteId} by {Author}", quote.Id, quote.Author);
        return quote;
    }

    public async Task<Quote> AddWithOutboxAsync(Func<Quote> createQuote, DateTime nowUtc, CancellationToken ct)
    {
        // Run the whole transaction through the execution strategy. Today the context has no
        // EnableRetryOnFailure, so this runs once; if retries are switched on later, a retry replays the
        // whole block (an explicit transaction cannot be retried statement by statement).
        var strategy = db.Database.CreateExecutionStrategy();
        var quote = await strategy.ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();   // a retried attempt starts from nothing
            var q = createQuote();

            await using var tx = await db.Database.BeginTransactionAsync(ct);
            db.Quotes.Add(q);
            await db.SaveChangesAsync(ct);   // INSERT the quote, gets its Id (still uncommitted)

            db.OutboxMessages.Add(OutboxMessage.QuoteCreated(q, nowUtc));
            await db.SaveChangesAsync(ct);   // INSERT the outbox row in the same transaction

            await tx.CommitAsync(ct);        // both rows become visible together, or neither does
            return q;
        });
        await listCache.InvalidateAsync();   // after the strategy returned, so the transaction is committed

        logger.LogInformation("Created quote {QuoteId} by {Author} with outbox message", quote.Id, quote.Author);
        return quote;
    }

    // Used by soft delete today, and by any future update/restore: all of them invalidate here.
    // SaveChangesAsync commits its own transaction (no explicit one is open), so the data is committed.
    public async Task UpdateAsync(Quote quote, CancellationToken ct)
    {
        await db.SaveChangesAsync(ct);
        await listCache.InvalidateAsync();
        logger.LogInformation("Updated quote {QuoteId} (deleted: {IsDeleted})", quote.Id, quote.IsDeleted);
    }

        // One query for many ids: WHERE Id IN (...), instead of one query per id.
    public Task<List<Quote>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken ct) =>
        db.Quotes.Where(q => ids.Contains(q.Id)).ToListAsync(ct);

    // No IgnoreQueryFilters: the soft-delete filter applies, so deleted quotes are not counted.
    public Task<int> CountAsync(CancellationToken ct) =>
        db.Quotes.CountAsync(ct);
}
