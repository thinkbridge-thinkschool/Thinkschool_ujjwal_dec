// OutboxMessage.cs
// Day 20: the transactional outbox. A row is written in the SAME transaction as the business change,
// so "quote saved" and "event recorded" either both happen or neither does. OutboxRelay publishes it later.
using System.Text.Json;

public class OutboxMessage
{
    public const int MaxMessageIdLength = 200;
    public const int MaxTypeLength = 100;
    public const int MaxLastErrorLength = 2000;
    public const string QuoteCreatedType = "QuoteCreated";

    public long Id { get; private set; }
    public string MessageId { get; private set; } = "";   // becomes the Service Bus MessageId; unique
    public string Type { get; private set; } = "";        // becomes the Service Bus Subject
    public string Payload { get; private set; } = "";     // JSON body
    public DateTime CreatedAt { get; private set; }
    public DateTime? SentAt { get; private set; }          // null = not published yet
    public int Attempts { get; private set; }              // failed publish attempts
    public string? LastError { get; private set; }

    private OutboxMessage() { }   // for EF

    public static OutboxMessage Create(string messageId, string type, string payload, DateTime createdAtUtc) =>
        new() { MessageId = messageId, Type = type, Payload = payload, CreatedAt = createdAtUtc };

    // Needs the quote's database Id, so call it after the quote has been inserted (inside the transaction).
    public static OutboxMessage QuoteCreated(Quote quote, DateTime createdAtUtc) =>
        Create($"quote-created-{quote.Id}", QuoteCreatedType,
            JsonSerializer.Serialize(new { quoteId = quote.Id, author = quote.Author, text = quote.Text }),
            createdAtUtc);

    public void MarkSent(DateTime sentAtUtc) => SentAt = sentAtUtc;

    public void RecordFailure(string error)
    {
        Attempts++;
        LastError = error.Length <= MaxLastErrorLength ? error : error[..MaxLastErrorLength];
    }
}
