using Messaging;

namespace Quotes.Contracts;

/// <summary>Published after a quote is committed. Consumers: none required yet (search, audit, feeds later).</summary>
public sealed record QuoteCreated(Guid QuoteId, string Author, string Text, string OwnerId, DateTime OccurredAtUtc) : IIntegrationEvent
{
    public string MessageId => $"quotes.quote-created.{QuoteId}";
}

/// <summary>
/// Published after a quote is soft-deleted. Consumer: Collections removes it from every collection.
/// Version is the quote's version at deletion, so delete -> restore -> delete gives two distinct MessageIds
/// instead of the second one being skipped as a duplicate.
/// </summary>
public sealed record QuoteDeleted(Guid QuoteId, int Version, DateTime OccurredAtUtc) : IIntegrationEvent
{
    public string MessageId => $"quotes.quote-deleted.{QuoteId}.v{Version}";
}
