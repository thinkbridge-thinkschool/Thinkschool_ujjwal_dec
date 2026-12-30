// ConsumerIdempotencyTests.cs
// Day 20 follow-up: claim-first consumer idempotency against real SQL Server.
// The live race: audit-A and audit-B got two copies of one message at the same moment, both passed a
// check-then-act guard and both did the work. Now the INSERT of the ProcessedMessage row, inside the same
// transaction as the work, is the gate.
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

[Collection(SqlServerCollection.Name)]
public class ConsumerIdempotencyTests(SqlServerFixture sql)
{
    private const string Body = """{"quoteId":22042,"author":"Ada","text":"Hello"}""";
    private const string MessageId = "quote-created-22042";

    [Fact]
    public async Task Handler_SameMessageTwiceInParallel_WorkRunsOnceAndOneRowExists()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        _ = factory.Services;   // start the app (and migrate) once, before the two parallel calls race to do it
        var work = new CountingWork { Delay = TimeSpan.FromSeconds(1) };   // slow, so the two calls overlap

        var results = await Task.WhenAll(
            Task.Run(() => HandleAsync(factory, work, "audit-A")),
            Task.Run(() => HandleAsync(factory, work, "audit-B")));

        Assert.Equal(1, work.Runs);
        Assert.Single(results, r => r is not null);   // one handled it
        Assert.Single(results, r => r is null);       // the other skipped it as a duplicate
        Assert.Equal(1, await CountRowsAsync(factory, "audit", MessageId));
    }

    [Fact]
    public async Task Inbox_SecondClaimWhileFirstInProgress_BlocksUntilCommitThenIsDuplicate()
    {
        // No read-only pre-check here: this proves the INSERT alone is the gate.
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var firstInWork = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseFirst = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var secondRanWork = false;

        var first = Task.Run(() => ClaimAsync(factory, async _ =>
        {
            firstInWork.SetResult();      // claim row inserted, transaction still open
            await releaseFirst.Task;
        }));
        await firstInWork.Task.WaitAsync(TimeSpan.FromSeconds(30));

        var second = Task.Run(() => ClaimAsync(factory, _ => { secondRanWork = true; return Task.CompletedTask; }));

        // The second INSERT waits on the first transaction's key lock.
        await Task.Delay(TimeSpan.FromMilliseconds(750));
        Assert.False(second.IsCompleted, "second claim should block while the first transaction is open");

        releaseFirst.SetResult();          // first commits
        Assert.True(await first);
        Assert.False(await second);        // then the second gets the unique-key violation
        Assert.False(secondRanWork);
        Assert.Equal(1, await CountRowsAsync(factory, "audit", MessageId));
    }

    [Fact]
    public async Task Handler_WorkThrows_ClaimRolledBack_LaterRunProcessesIt()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var work = new CountingWork { FailuresLeft = 1 };

        // Delivery 1: work fails. The exception reaches the caller (the processor would abandon the message).
        await Assert.ThrowsAsync<InvalidOperationException>(() => HandleAsync(factory, work, "audit-A"));
        Assert.Equal(0, await CountRowsAsync(factory, "audit", MessageId));   // no claim left behind

        // Delivery 2: works, and is not mistaken for a duplicate.
        var evt = await HandleAsync(factory, work, "audit-B");

        Assert.NotNull(evt);
        Assert.Equal(22042, evt.QuoteId);
        Assert.Equal(2, work.Runs);
        Assert.Equal(1, await CountRowsAsync(factory, "audit", MessageId));

        // Delivery 3 (e.g. Complete was lost): skipped as a duplicate, work not run again.
        Assert.Null(await HandleAsync(factory, work, "audit-A"));
        Assert.Equal(2, work.Runs);
    }

    [Fact]
    public async Task Handler_BadBody_ThrowsAndLeavesNoClaim()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);
        var work = new CountingWork();

        await Assert.ThrowsAsync<JsonException>(() => HandleAsync(factory, work, "audit-A", body: "not json"));

        Assert.Equal(0, work.Runs);
        Assert.Equal(0, await CountRowsAsync(factory, "audit", MessageId));   // redelivery -> DLQ path unchanged
    }

    [Fact]
    public async Task Inbox_SameMessageIdOnAnotherSubscription_IsNotADuplicate()
    {
        await using var factory = new QuotesApiFactory(sql.ConnectionString);

        Assert.True(await ClaimAsync(factory, _ => Task.CompletedTask, "audit"));
        Assert.False(await ClaimAsync(factory, _ => Task.CompletedTask, "audit"));
        Assert.True(await ClaimAsync(factory, _ => Task.CompletedTask, "notifications"));

        Assert.Equal(1, await CountRowsAsync(factory, "audit", MessageId));
        Assert.Equal(1, await CountRowsAsync(factory, "notifications", MessageId));
    }

    // --- helpers ---

    // One scope (DbContext + transaction) per call, as QuoteEventsConsumer does per message.
    private static async Task<QuoteCreatedEvent?> HandleAsync(
        QuotesApiFactory factory, IQuoteCreatedWork work, string consumer, string body = Body)
    {
        using var scope = factory.Services.CreateScope();
        var handler = new QuoteEventHandler(
            scope.ServiceProvider.GetRequiredService<ProcessedMessageInbox>(), work,
            NullLogger<QuoteEventHandler>.Instance);
        return await handler.HandleAsync(consumer, "audit", MessageId, body, deliveryCount: 1, CancellationToken.None);
    }

    private static async Task<bool> ClaimAsync(
        QuotesApiFactory factory, Func<CancellationToken, Task> work, string subscription = "audit")
    {
        using var scope = factory.Services.CreateScope();
        var inbox = scope.ServiceProvider.GetRequiredService<ProcessedMessageInbox>();
        return await inbox.TryProcessOnceAsync(subscription, MessageId, work, CancellationToken.None);
    }

    private static async Task<int> CountRowsAsync(QuotesApiFactory factory, string subscription, string messageId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<QuoteDbContext>();
        return await db.ProcessedMessages.CountAsync(m => m.Subscription == subscription && m.MessageId == messageId);
    }

    private sealed class CountingWork : IQuoteCreatedWork
    {
        private int _runs;
        public int Runs => _runs;
        public TimeSpan Delay { get; init; }
        public int FailuresLeft { get; set; }

        public async Task DoAsync(QuoteCreatedEvent evt, string subscription, CancellationToken ct)
        {
            Interlocked.Increment(ref _runs);
            if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct);
            if (FailuresLeft > 0)
            {
                FailuresLeft--;
                throw new InvalidOperationException("work failed");
            }
        }
    }
}
