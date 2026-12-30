// QuoteEventsConsumer.cs
using System.Text.Json;
using Azure.Messaging.ServiceBus;

public record QuoteCreatedEvent(int QuoteId, string Author, string Text);

// The "work" a subscriber does for a QuoteCreated event. A seam so tests can make it slow or make it fail.
public interface IQuoteCreatedWork
{
    Task DoAsync(QuoteCreatedEvent evt, string subscription, CancellationToken ct);
}

// The demo work: pretend it takes a second (e.g. write an audit record, send a notification).
public sealed class SimulatedQuoteCreatedWork : IQuoteCreatedWork
{
    public Task DoAsync(QuoteCreatedEvent evt, string subscription, CancellationToken ct) =>
        Task.Delay(TimeSpan.FromSeconds(1), ct);
}

// Per-message logic without Service Bus types, so it can be tested against SQL Server directly.
// Scoped: one DbContext (and one transaction) per message.
public sealed class QuoteEventHandler(
    ProcessedMessageInbox inbox, IQuoteCreatedWork work, ILogger<QuoteEventHandler> logger)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>Returns the handled event, or null if the message was a duplicate and the work was skipped.
    /// Throws (after rolling back the claim) if the body is bad or the work fails.</summary>
    public async Task<QuoteCreatedEvent?> HandleAsync(
        string consumerName, string subscription, string messageId, string body, int deliveryCount, CancellationToken ct)
    {
        // Cheap fast path for the common redelivery case. Not the gate: see TryProcessOnceAsync.
        if (await inbox.WasProcessedAsync(subscription, messageId, ct))
        {
            LogDuplicate(consumerName, subscription, messageId);
            return null;
        }

        logger.LogInformation("[{Consumer}] {Subscription} received {MessageId} (delivery {DeliveryCount})",
            consumerName, subscription, messageId, deliveryCount);

        QuoteCreatedEvent? evt = null;
        var didWork = await inbox.TryProcessOnceAsync(subscription, messageId, async token =>
        {
            // A bad body throws here, inside the transaction: the claim is rolled back and the message
            // is abandoned, redelivered and dead-lettered after MaxDeliveryCount, as before.
            evt = JsonSerializer.Deserialize<QuoteCreatedEvent>(body, Json)
                  ?? throw new JsonException("Empty message body");
            await work.DoAsync(evt, subscription, token);
        }, ct);

        if (!didWork)
        {
            LogDuplicate(consumerName, subscription, messageId);
            return null;
        }
        return evt;
    }

    private void LogDuplicate(string consumerName, string subscription, string messageId) =>
        logger.LogInformation("[{Consumer}] {Subscription} duplicate {MessageId} skipped",
            consumerName, subscription, messageId);
}

public sealed class QuoteEventsConsumer(
    ServiceBusClient client,
    IServiceScopeFactory scopes,
    ILogger<QuoteEventsConsumer> logger,
    string subscription,
    string consumerName) : BackgroundService
{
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
        var ct = args.CancellationToken;

        // Claim-first in one DB transaction (see QuoteEventHandler / ProcessedMessageInbox).
        // An exception here propagates to the processor: message abandoned, retried, then dead-lettered.
        using var scope = scopes.CreateScope();
        var handler = scope.ServiceProvider.GetRequiredService<QuoteEventHandler>();
        var evt = await handler.HandleAsync(consumerName, subscription, message.MessageId,
            message.Body.ToString(), message.DeliveryCount, ct);

        // Committed (or a duplicate) before we complete. If Complete fails, the redelivery is skipped as a duplicate.
        await args.CompleteMessageAsync(message, ct);
        if (evt is not null)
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