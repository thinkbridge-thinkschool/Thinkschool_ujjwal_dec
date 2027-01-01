namespace Messaging;

// Interfaces only. Each module implements them in its Infrastructure, against its OWN schema
// (e.g. quotes.OutboxMessages, collections.ProcessedMessages), so a module never touches another's tables.

/// <summary>
/// Records an integration event in the module's outbox table. Must run in the same database transaction as the
/// business change (same DbContext), so "changed" and "event recorded" happen together or not at all.
/// </summary>
public interface IOutbox
{
    Task EnqueueAsync(IIntegrationEvent integrationEvent, CancellationToken ct);
}

/// <summary>Sends outbox rows to the transport (in-process dispatcher today, Azure Service Bus later).</summary>
public interface IIntegrationEventPublisher
{
    Task PublishAsync(OutboxEnvelope envelope, CancellationToken ct);
}

/// <summary>What the relay reads from an outbox table and hands to the publisher.</summary>
public sealed record OutboxEnvelope(string MessageId, string Type, string Payload, DateTime OccurredAtUtc);

/// <summary>Handles one integration event type in the consuming module. Must be idempotent (see IInbox).</summary>
public interface IIntegrationEventHandler<in TEvent> where TEvent : IIntegrationEvent
{
    Task HandleAsync(TEvent integrationEvent, CancellationToken ct);
}

/// <summary>
/// Claim-first idempotency for consumers: insert (MessageId, Consumer) into the module's ProcessedMessages table
/// in the same transaction as the handler's changes. False = already processed, skip it.
/// </summary>
public interface IInbox
{
    Task<bool> TryClaimAsync(string messageId, string consumer, CancellationToken ct);
}
