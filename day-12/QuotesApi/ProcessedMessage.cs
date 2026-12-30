// ProcessedMessage.cs
// Day 20: consumer-side idempotency ("inbox"). One row per (subscription, MessageId) that was handled.
// The composite primary key is what makes a second insert of the same pair fail, i.e. a duplicate.
public class ProcessedMessage
{
    public const int MaxSubscriptionLength = 100;

    public string Subscription { get; private set; } = "";
    public string MessageId { get; private set; } = "";
    public DateTime ProcessedAt { get; private set; }

    private ProcessedMessage() { }   // for EF

    public static ProcessedMessage Create(string subscription, string messageId, DateTime processedAtUtc) =>
        new() { Subscription = subscription, MessageId = messageId, ProcessedAt = processedAtUtc };
}
