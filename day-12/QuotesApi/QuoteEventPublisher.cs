// QuoteEventPublisher.cs
using System.Text.Json;
using Azure.Messaging.ServiceBus;

public interface IQuoteEventPublisher
{
    Task PublishQuoteCreatedAsync(Quote quote, CancellationToken ct);
}

public sealed class ServiceBusQuoteEventPublisher(ServiceBusClient client) : IQuoteEventPublisher, IAsyncDisposable
{
    public const string Topic = "quote-events";
    private readonly ServiceBusSender _sender = client.CreateSender(Topic);

    public Task PublishQuoteCreatedAsync(Quote quote, CancellationToken ct)
    {
        var body = JsonSerializer.Serialize(new { quoteId = quote.Id, author = quote.Author, text = quote.Text });
        var message = new ServiceBusMessage(body)
        {
            MessageId = $"quote-created-{quote.Id}",
            Subject = "QuoteCreated",
            ContentType = "application/json",
        };
        return _sender.SendMessageAsync(message, ct);
    }

    public ValueTask DisposeAsync() => _sender.DisposeAsync();
}

public sealed class NoOpQuoteEventPublisher : IQuoteEventPublisher
{
    public Task PublishQuoteCreatedAsync(Quote quote, CancellationToken ct) => Task.CompletedTask;
}