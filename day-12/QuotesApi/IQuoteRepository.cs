// IQuoteRepository.cs
public interface IQuoteRepository
{
    Task<IReadOnlyList<Quote>> GetPageAsync(int page, int size, CancellationToken ct);
    Task<Quote?> GetByIdAsync(int id, CancellationToken ct);
    Task<Quote> AddAsync(Quote quote, CancellationToken ct);
    Task UpdateAsync(Quote quote, CancellationToken ct);
    Task<List<Quote>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken ct);
    /// <summary>How many live quotes there are. Soft-deleted quotes are not counted.</summary>
    Task<int> CountAsync(CancellationToken ct);
}
