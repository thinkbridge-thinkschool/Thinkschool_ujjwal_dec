// QuoteEventPublisher.cs
using Azure.Messaging.ServiceBus;

// Day 20: publishes one outbox row as-is. The row already carries the MessageId, Type and JSON payload,
// so a re-send after a crash produces a byte-identical message with the SAME MessageId.
public interface IQuoteEventPublisher
{
    Task PublishAsync(OutboxMessage message, CancellationToken ct);
}

public sealed class ServiceBusQuoteEventPublisher(ServiceBusClient client) : IQuoteEventPublisher, IAsyncDisposable
{
    public const string Topic = "quote-events";
    private readonly ServiceBusSender _sender = client.CreateSender(Topic);

    public Task PublishAsync(OutboxMessage outbox, CancellationToken ct)
    {
        var message = new ServiceBusMessage(outbox.Payload)
        {
            MessageId = outbox.MessageId,
            Subject = outbox.Type,
            ContentType = "application/json",
        };
        return _sender.SendMessageAsync(message, ct);
    }

    public ValueTask DisposeAsync() => _sender.DisposeAsync();
}

// Used when no Service Bus namespace is configured (tests, local without Azure).
public sealed class NoOpQuoteEventPublisher : IQuoteEventPublisher
{
    public Task PublishAsync(OutboxMessage message, CancellationToken ct) => Task.CompletedTask;
}
