// IQuoteRepository.cs
public interface IQuoteRepository
{
    Task<IReadOnlyList<Quote>> GetPageAsync(int page, int size, CancellationToken ct);
    Task<Quote?> GetByIdAsync(int id, CancellationToken ct);
    Task<Quote> AddAsync(Quote quote, CancellationToken ct);
    Task UpdateAsync(Quote quote, CancellationToken ct);
    Task<List<Quote>> GetByIdsAsync(IReadOnlyCollection<int> ids, CancellationToken ct);
}
