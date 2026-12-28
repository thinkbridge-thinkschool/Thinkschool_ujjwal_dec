// QuoteCreatedWorker.cs
public sealed class QuoteCreatedWorker(
    QuoteCreatedQueue queue,
    IServiceScopeFactory scopes,
    ILogger<QuoteCreatedWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("QuoteCreatedWorker started");
        try
        {
            await foreach (var quoteId in queue.ReadAllAsync(stoppingToken))
            {
                logger.LogInformation("Processing quote {QuoteId}", quoteId);

                using var scope = scopes.CreateScope();
                var repo = scope.ServiceProvider.GetRequiredService<IQuoteRepository>();
                var quote = await repo.GetByIdAsync(quoteId, stoppingToken);

                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);

                logger.LogInformation("Finished quote {QuoteId} by {Author}", quoteId, quote?.Author);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            logger.LogInformation("QuoteCreatedWorker stopping, {Pending} item(s) left in the queue", queue.Count);
        }
    }
}