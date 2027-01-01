using Messaging;

namespace Collections.Contracts;

/// <summary>
/// Published once per collection that lost a quote because the quote was deleted (handling QuoteDeleted).
/// Consumer (planned): Notifications tells the owner. Not published when the owner removes a quote themselves.
/// </summary>
public sealed record QuoteDroppedFromCollection(Guid CollectionId, string OwnerId, Guid QuoteId, DateTime OccurredAtUtc) : IIntegrationEvent
{
    public string MessageId => $"collections.quote-dropped.{CollectionId}.{QuoteId}";
}
