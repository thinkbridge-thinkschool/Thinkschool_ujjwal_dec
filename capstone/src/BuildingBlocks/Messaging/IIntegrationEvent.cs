namespace Messaging;

/// <summary>
/// A fact one module publishes for others, through the outbox. Lives in the publisher's Contracts project,
/// so it is the ONLY shape other modules may depend on: add fields, never rename or remove them.
/// </summary>
public interface IIntegrationEvent
{
    /// <summary>
    /// Deterministic per business fact (e.g. "quotes.quote-created.{quoteId}"), so a re-published event has the
    /// same id. It is the outbox row's unique key, the broker MessageId, and the consumers' idempotency key.
    /// </summary>
    string MessageId { get; }

    DateTime OccurredAtUtc { get; }
}
