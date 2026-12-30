// OutboxProcessor.cs
// Day 20: the outbox relay. OutboxProcessor does one batch (scoped, testable); OutboxRelay runs it on a timer.
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

public sealed class OutboxOptions
{
    public const string SectionName = "Outbox";

    // Crash simulation for the Day 20 demo. Honoured ONLY in Development (forced off elsewhere at registration).
    /// <summary>Throw before publishing: the row counts a failed attempt and stays unsent.</summary>
    public bool SimulatePublishFailure { get; set; }
    /// <summary>Kill the process after a successful publish but before SentAt is saved.</summary>
    public bool SimulateCrashAfterPublish { get; set; }
}

// Seam for "the process died here". Production calls Environment.FailFast; tests throw instead,
// which leaves the database exactly as a real crash would (publish done, SentAt not saved).
public interface IProcessTerminator
{
    void Terminate(string reason);
}

public sealed class FailFastProcessTerminator : IProcessTerminator
{
    public void Terminate(string reason) => Environment.FailFast(reason);
}

public sealed class OutboxProcessor(
    QuoteDbContext db,
    IQuoteEventPublisher publisher,
    IClock clock,
    IOptions<OutboxOptions> options,
    IProcessTerminator terminator,
    ILogger<OutboxProcessor> logger)
{
    public const int BatchSize = 20;

    /// <summary>Publishes up to <see cref="BatchSize"/> unsent rows, oldest first. Returns how many were sent.</summary>
    public async Task<int> ProcessBatchAsync(CancellationToken ct)
    {
        var batch = await db.OutboxMessages
            .Where(m => m.SentAt == null)
            .OrderBy(m => m.Id)
            .Take(BatchSize)
            .ToListAsync(ct);

        var sent = 0;
        foreach (var message in batch)
        {
            try
            {
                if (options.Value.SimulatePublishFailure)
                    throw new InvalidOperationException("Simulated publish failure (Outbox:SimulatePublishFailure)");

                await publisher.PublishAsync(message, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
            {
                // Row stays unsent; the next run tries again. Only the exception message is stored, never config.
                message.RecordFailure(ex.Message);
                await db.SaveChangesAsync(ct);
                logger.LogWarning("Outbox publish failed for {MessageId} (attempt {Attempts}): {Error}",
                    message.MessageId, message.Attempts, ex.Message);
                continue;
            }

            // The dangerous gap: the broker has the message but the database doesn't know yet.
            // A crash here means the next run publishes the SAME MessageId again (at-least-once).
            if (options.Value.SimulateCrashAfterPublish)
            {
                logger.LogCritical("SIMULATED CRASH after publishing {MessageId}, before SentAt was saved", message.MessageId);
                terminator.Terminate($"Simulated crash after publishing {message.MessageId}");
            }

            // Saved per row, so a crash mid-batch only re-sends the one in-flight row.
            message.MarkSent(clock.UtcNow.UtcDateTime);
            await db.SaveChangesAsync(ct);
            sent++;
            logger.LogInformation("Outbox published {MessageId} ({Type})", message.MessageId, message.Type);
        }
        return sent;
    }
}

public sealed class OutboxRelay(IServiceScopeFactory scopes, ILogger<OutboxRelay> logger) : BackgroundService
{
    public static readonly TimeSpan Interval = TimeSpan.FromSeconds(2);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        logger.LogInformation("OutboxRelay started, polling every {Interval}", Interval);
        using var timer = new PeriodicTimer(Interval);
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                try
                {
                    using var scope = scopes.CreateScope();   // fresh DbContext every tick
                    await scope.ServiceProvider.GetRequiredService<OutboxProcessor>().ProcessBatchAsync(stoppingToken);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    // e.g. database unreachable: log and try again next tick instead of killing the host.
                    logger.LogError(ex, "OutboxRelay batch failed");
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        logger.LogInformation("OutboxRelay stopped");
    }
}
