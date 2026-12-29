// QuoteEventsConsumer.cs
using System.Collections.Concurrent;
using System.Text.Json;
using Azure.Messaging.ServiceBus;

public record QuoteCreatedEvent(int QuoteId, string Author, string Text);

public sealed class ProcessedMessageStore
{
    private readonly ConcurrentDictionary<string, byte> _seen = new();
    public bool WasProcessed(string key) => _seen.ContainsKey(key);
    public void MarkProcessed(string key) => _seen.TryAdd(key, 0);
}

public sealed class QuoteEventsConsumer(
    ServiceBusClient client,
    ProcessedMessageStore store,
    ILogger<QuoteEventsConsumer> logger,
    string subscription,
    string consumerName) : BackgroundService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private ServiceBusProcessor? _processor;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        _processor = client.CreateProcessor(ServiceBusQuoteEventPublisher.Topic, subscription,
            new ServiceBusProcessorOptions { AutoCompleteMessages = false, MaxConcurrentCalls = 1 });
        _processor.ProcessMessageAsync += HandleAsync;
        _processor.ProcessErrorAsync += args =>
        {
            logger.LogWarning("[{Consumer}] {Subscription} error from {Source}: {Error}",
                consumerName, subscription, args.ErrorSource, args.Exception.Message);
            return Task.CompletedTask;
        };

        await _processor.StartProcessingAsync(stoppingToken);
        logger.LogInformation("[{Consumer}] listening on {Subscription}", consumerName, subscription);

        try { await Task.Delay(Timeout.Infinite, stoppingToken); }
        catch (OperationCanceledException) { }
    }

    private async Task HandleAsync(ProcessMessageEventArgs args)
    {
        var message = args.Message;
        var key = $"{subscription}:{message.MessageId}";

        if (store.WasProcessed(key))
        {
            logger.LogInformation("[{Consumer}] {Subscription} duplicate {MessageId} skipped",
                consumerName, subscription, message.MessageId);
            await args.CompleteMessageAsync(message, args.CancellationToken);
            return;
        }

        logger.LogInformation("[{Consumer}] {Subscription} received {MessageId} (delivery {DeliveryCount})",
            consumerName, subscription, message.MessageId, message.DeliveryCount);

        var evt = JsonSerializer.Deserialize<QuoteCreatedEvent>(message.Body.ToString(), Json)
                  ?? throw new JsonException("Empty message body");

        await Task.Delay(TimeSpan.FromSeconds(1), args.CancellationToken);

        store.MarkProcessed(key);
        await args.CompleteMessageAsync(message, args.CancellationToken);
        logger.LogInformation("[{Consumer}] {Subscription} handled quote {QuoteId} by {Author}",
            consumerName, subscription, evt.QuoteId, evt.Author);
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        if (_processor is not null)
        {
            await _processor.StopProcessingAsync(cancellationToken);
            await _processor.DisposeAsync();
            logger.LogInformation("[{Consumer}] {Subscription} stopped", consumerName, subscription);
        }
        await base.StopAsync(cancellationToken);
    }
}