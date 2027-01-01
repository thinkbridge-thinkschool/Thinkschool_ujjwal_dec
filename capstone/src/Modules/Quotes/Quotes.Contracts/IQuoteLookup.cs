namespace Quotes.Contracts;

/// <summary>
/// The Quotes module's one synchronous, in-process query for other modules (implemented in Quotes.Infrastructure).
/// Collections asks it before adding a quote. Returns only what callers need, never the Quote entity.
/// </summary>
public interface IQuoteLookup
{
    Task<QuoteStatus> GetStatusAsync(Guid quoteId, CancellationToken ct);
}

public enum QuoteStatus { NotFound = 0, Live, Deleted }
