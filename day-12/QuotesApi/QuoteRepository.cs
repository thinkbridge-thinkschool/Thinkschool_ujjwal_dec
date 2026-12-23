// QuoteRepository.cs
using Microsoft.EntityFrameworkCore;

public class QuoteRepository(QuoteDbContext db, ILogger<QuoteRepository> logger) : IQuoteRepository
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
        logger.LogInformation("Created quote {QuoteId} by {Author}", quote.Id, quote.Author);
        return quote;
    }

    public async Task UpdateAsync(Quote quote, CancellationToken ct)
    {
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Updated quote {QuoteId} (deleted: {IsDeleted})", quote.Id, quote.IsDeleted);
    }

        // One query for many ids: WHERE Id IN (...), instead of one query per id.
    public Task<List<Quote>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken ct) =>
        db.Quotes.Where(q => ids.Contains(q.Id)).ToListAsync(ct);

    // No IgnoreQueryFilters: the soft-delete filter applies, so deleted quotes are not counted.
    public Task<int> CountAsync(CancellationToken ct) =>
        db.Quotes.CountAsync(ct);
}
