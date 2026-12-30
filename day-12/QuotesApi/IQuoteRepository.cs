// IQuoteRepository.cs
public interface IQuoteRepository
{
    Task<IReadOnlyList<Quote>> GetPageAsync(int page, int size, CancellationToken ct);
    Task<Quote?> GetByIdAsync(int id, CancellationToken ct);
    Task<Quote> AddAsync(Quote quote, CancellationToken ct);
    /// <summary>
    /// Day 20: inserts the quote and its QuoteCreated outbox row in one database transaction.
    /// <paramref name="createQuote"/> builds a fresh entity, so a retried attempt never reuses a half-saved one.
    /// </summary>
    Task<Quote> AddWithOutboxAsync(Func<Quote> createQuote, DateTime nowUtc, CancellationToken ct);
    Task UpdateAsync(Quote quote, CancellationToken ct);
    Task<List<Quote>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken ct);
    /// <summary>How many live quotes there are. Soft-deleted quotes are not counted.</summary>
    Task<int> CountAsync(CancellationToken ct);
}
