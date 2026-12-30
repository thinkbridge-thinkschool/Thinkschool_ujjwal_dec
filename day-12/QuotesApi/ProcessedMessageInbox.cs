// ProcessedMessageInbox.cs
// Day 20: consumer idempotency in the database (replaces the in-memory ProcessedMessageStore),
// so it survives restarts and is shared by every consumer instance.
// Follow-up: claim-first. The first version checked, did the work, then inserted (check-then-act),
// so two competing consumers could both run the work for the same message.
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

public sealed class ProcessedMessageInbox(QuoteDbContext db, IClock clock)
{
    // Read-only fast path only: it can say "already done", but it is NOT the gate (two readers can both see nothing).
    public Task<bool> WasProcessedAsync(string subscription, string messageId, CancellationToken ct) =>
        db.ProcessedMessages.AsNoTracking()
            .AnyAsync(m => m.Subscription == subscription && m.MessageId == messageId, ct);

    /// <summary>
    /// Claim-first, exactly-once processing per (subscription, MessageId):
    /// 1. BEGIN TRAN, INSERT the ProcessedMessage row, SaveChanges. This INSERT is the real gate:
    ///    a second consumer inserting the same key blocks on the key lock until the first commits
    ///    (then gets error 2627/2601) or rolls back (then its insert succeeds and it does the work).
    /// 2. Run <paramref name="work"/> inside the same transaction.
    /// 3. COMMIT. If the work throws, ROLLBACK (the claim disappears) and the exception is rethrown,
    ///    so the message is abandoned, redelivered and eventually dead-lettered.
    /// Returns true if this call did the work, false if the message was a duplicate (work NOT run).
    /// </summary>
    public async Task<bool> TryProcessOnceAsync(
        string subscription, string messageId, Func<CancellationToken, Task> work, CancellationToken ct)
    {
        // Same pattern as QuoteRepository.AddWithOutboxAsync. No retry strategy is configured today; if one is
        // added, a transient failure replays the whole block (claim + work), which is safe because the claim
        // was rolled back with it.
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            db.ChangeTracker.Clear();
            await using var tx = await db.Database.BeginTransactionAsync(ct);

            db.ProcessedMessages.Add(ProcessedMessage.Create(subscription, messageId, clock.UtcNow.UtcDateTime));
            try
            {
                await db.SaveChangesAsync(ct);   // the claim; blocks here while another consumer holds it
            }
            catch (DbUpdateException ex) when (IsUniqueKeyViolation(ex))
            {
                await tx.RollbackAsync(CancellationToken.None);
                db.ChangeTracker.Clear();
                return false;                    // someone else already did (and committed) the work
            }

            try
            {
                await work(ct);
            }
            catch
            {
                await tx.RollbackAsync(CancellationToken.None);   // release the claim so a redelivery can retry
                db.ChangeTracker.Clear();
                throw;
            }

            await tx.CommitAsync(ct);   // if this throws, disposing tx rolls back: claim released
            return true;
        });
    }

    // 2627: PRIMARY KEY / UNIQUE constraint violation. 2601: duplicate key in a unique index.
    private static bool IsUniqueKeyViolation(DbUpdateException ex) =>
        ex.InnerException is SqlException { Number: 2627 or 2601 };
}
