// QuoteRepository.cs
using Microsoft.EntityFrameworkCore;

public class QuoteRepository(QuoteDbContext db, ILogger<QuoteRepository> logger) : IQuoteRepository
{
    public async Task<IReadOnlyList<Quote>> GetPageAsync(int page, int size, CancellationToken ct) =>
        await db.Quotes.AsNoTracking()
            .OrderBy(q => q.Id)
            .Skip((page - 1) * size).Take(size)
            .ToListAsync(ct);

    public Task<Quote?> GetByIdAsync(int id, CancellationToken ct) =>
        db.Quotes.AsNoTracking().FirstOrDefaultAsync(q => q.Id == id, ct);

    public async Task<Quote> AddAsync(Quote quote, CancellationToken ct)
    {
        db.Quotes.Add(quote);
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Created quote {QuoteId} by {Author}", quote.Id, quote.Author);
        return quote;
    }

    public async Task<bool> DeleteAsync(int id, CancellationToken ct)
    {
        var rows = await db.Quotes.Where(q => q.Id == id).ExecuteDeleteAsync(ct);
        logger.LogInformation("Delete quote {QuoteId} affected {Rows} rows", id, rows);
        return rows > 0;
    }
}