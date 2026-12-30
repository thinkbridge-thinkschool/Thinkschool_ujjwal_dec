# Day 20: The outbox pattern

Branch: `day-20/outbox`. Nothing was committed or pushed. All code changes are in `day-12/`.

## Files changed

**New (API, `day-12/QuotesApi/`)**
- `OutboxMessage.cs`: outbox entity. It has the `QuoteCreated(quote, now)` factory, which builds MessageId `quote-created-{id}` and the JSON payload `{quoteId, author, text}`. It also has `MarkSent` and `RecordFailure`, which does `Attempts++` and cuts `LastError` to 2000 characters.
- `ProcessedMessage.cs`: inbox entity. Its primary key is (Subscription, MessageId).
- `OutboxProcessor.cs`: holds four types:
  - `OutboxOptions`: the two crash-simulation switches.
  - `IProcessTerminator` / `FailFastProcessTerminator`: a seam around `Environment.FailFast`.
  - `OutboxProcessor`: scoped, with `ProcessBatchAsync`.
  - `OutboxRelay`: a `BackgroundService` on a 2-second `PeriodicTimer`.
- `ProcessedMessageInbox.cs`: DB-backed idempotency, with `WasProcessedAsync` (a fast-path check) and `TryProcessOnceAsync`, which claims first. This class replaces the in-memory `ProcessedMessageStore`. The follow-up section below explains the change.
- `Migrations/20261230044115_AddOutboxAndProcessedMessages.cs` (+ `.Designer.cs`)

**Modified (API)**
- `QuoteDbContext.cs`: two DbSets and their mapping:
  - unique index on `MessageId`
  - filtered index `IX_OutboxMessages_Unsent` on `Id WHERE [SentAt] IS NULL`
  - composite primary key on `ProcessedMessages`
- `IQuoteRepository.cs`, `QuoteRepository.cs`: new `AddWithOutboxAsync`, which writes the quote and its outbox row in one explicit transaction, inside `CreateExecutionStrategy().ExecuteAsync`.
- `QuoteEndpoints.cs`: POST calls `AddWithOutboxAsync` and then the Day 18 queue enqueue. The direct Service Bus publish is gone. Response codes are the same as before: 201, 400, 401, 403.
- `QuoteEventPublisher.cs`: `IQuoteEventPublisher.PublishAsync(OutboxMessage)` replaces `PublishQuoteCreatedAsync(Quote)`. The Service Bus message takes MessageId, Subject (= Type) and body (= Payload) from the row. The NoOp publisher is kept.
- `QuoteEventsConsumer.cs`: opens a new DI scope for each message and calls `QuoteEventHandler`. The same file now holds `QuoteEventHandler` and `IQuoteCreatedWork` / `SimulatedQuoteCreatedWork` (the 1-second demo work).
- `ServiceExtensions.cs`: new `AddOutbox(config)`. It binds the options, forces the simulation switches off outside Development, and registers the processor and inbox. `OutboxRelay` and the consumers now receive `IServiceScopeFactory`.
- `Migrations/QuoteDbContextModelSnapshot.cs`: regenerated.

**Tests**
- New: `Quotes.Tests.Integration/OutboxTests.cs` (5 tests), `Quotes.Tests.Integration/ConsumerIdempotencyTests.cs` (5 tests) and `Quotes.Tests.Unit/OutboxOptionsTests.cs` (4 cases).
- Modified: `Quotes.Tests.Integration/MigrationTests.cs`, which now also expects the `OutboxMessages` and `ProcessedMessages` tables.

CI was not changed.

## Design

- **Write side.** POST runs one transaction with two inserts:
  1. `INSERT Quotes`, which returns the new Id.
  2. `INSERT OutboxMessages` with MessageId `quote-created-{id}`.

  Then it commits. If the commit fails, neither row exists. The endpoint never calls the broker, so a Service Bus outage can neither fail a request nor lose an event.
- **Relay.** `OutboxProcessor.ProcessBatchAsync` loads up to 20 rows `WHERE SentAt IS NULL ORDER BY Id` and handles them one at a time:
  1. Publish the row.
  2. Set `SentAt` and save.

  It saves after each row, so a crash in the middle of a batch only re-sends the one row in flight. When a publish fails, it does `Attempts++`, sets `LastError`, saves, logs a warning and moves on to the next row. The row stays unsent. `OutboxRelay` opens a new scope every 2 seconds. It logs a failed batch (for example, the database is down) and carries on. It ends cleanly when the stopping token fires.
- **At-least-once.** If the process dies after a publish but before `SentAt` is saved, the next run publishes the row again with the **same** MessageId. Consumers deduplicate on (subscription, MessageId). Service Bus duplicate detection would also catch it if it were turned on for the topic.
- **Consumer side.** The consumer claims the message first, inside one DB transaction. See the section "Race found in live test and fix" below. A bad body still throws: the claim is rolled back, and the message is abandoned, redelivered, and dead-lettered after `MaxDeliveryCount`, as on Day 19.
- **Crash simulation** (`Outbox:SimulatePublishFailure`, `Outbox:SimulateCrashAfterPublish`). Both default to false, and a `PostConfigure` forces both off unless the environment is Development. The crash switch writes a `SIMULATED CRASH after publishing {MessageId}, before SentAt was saved` line at Critical level, then calls `Environment.FailFast` through `IProcessTerminator`. Tests swap in a terminator that throws, which stops processing at exactly the same point.

## Test results

Run from `day-12/` with `dotnet build Quotes.slnx` (0 warnings, 0 errors) and then `dotnet test Quotes.slnx --no-build`, after the race fix:

```
Passed!  - Failed:     0, Passed:    71, Skipped:     0, Total:    71, Duration: 1 s - Quotes.Tests.Unit.dll (net10.0)
Passed!  - Failed:     0, Passed:    92, Skipped:     0, Total:    92, Duration: 6 m 5 s - Quotes.Tests.Integration.dll (net10.0)
```

163 tests in total, 0 failed. 14 of them are new for Day 20 (4 unit, 10 integration). The other 149 tests from before Day 20 still pass. I ran the two race tests 3 more times on their own, and they passed every time.

What the new tests prove:
- POST saves the quote and exactly one unsent outbox row, with the right MessageId, Type and payload. An invalid POST writes no rows at all.
- With a failing publisher, the row stays unsent with Attempts = 1 and LastError set. A later run sends it and sets `SentAt`. A third run sends nothing.
- When the process "crashes" after a publish but before the save, the next run publishes the same `quote-created-{id}` again, so the publisher sees it twice. Then `SentAt` is set.
- `SimulatePublishFailure` counts as a failed attempt and nothing is published.
- Consumer idempotency: covered by the tests listed in the follow-up section below.
- The simulation switches only take effect in Development.

## Things I was unsure about / decisions to check

1. **No `EnableRetryOnFailure`.** `UseSqlServer` is called without it. I used `CreateExecutionStrategy().ExecuteAsync` anyway, which costs nothing. The lambda is safe to retry: it clears the change tracker and builds a new `Quote` through a `Func<Quote>`. That is why `AddWithOutboxAsync` takes a factory and not an entity.
2. **The relay only runs when `ServiceBus:Namespace` is set.** Without a broker, the NoOp publisher would mark every row "sent" and the events would be lost for good. Instead, rows wait in the table and are sent once Service Bus is configured. Side effect: tests and local runs without Azure never run the relay, so the tests call `OutboxProcessor` directly.
3. **`Attempts` counts failures only.** It is not incremented on success, so a row that works first time has `Attempts = 0`. There is no maximum attempt count or backoff yet: a row that always fails is retried every 2 seconds and logs a warning each time.
4. **Competing consumers on the same subscription (audit-A and audit-B).** The first version let both consumers run the work. That is now fixed: see the section below.
5. **Filtered index on the primary key column.** `IX_OutboxMessages_Unsent` is `(Id) WHERE SentAt IS NULL`. It stays small as sent rows pile up. A plain index on `(SentAt, Id)` would also work. Nothing deletes old sent rows yet.
6. **Single relay instance assumed.** With more than one API instance, two relays could pick up the same rows and publish them twice. That is still correct under at-least-once plus consumer dedupe, but wasteful. A fix would be `UPDLOCK, READPAST` or a lease column.
7. **The migration was generated with `dotnet ef migrations add`** in `day-12/QuotesApi`. I set `KeyVault__Uri`, `ServiceBus__Namespace` and `ApplicationInsights__ConnectionString` to empty so design time never called Azure. The tool printed a warning that the EF tools (10.0.15) are older than the runtime (10.0.16). It did no harm.
8. **The crash simulation needs Service Bus** (`ServiceBus:Namespace` set, Development environment), because the relay only runs in that setup. I did not start the API.

## Race found in live test and fix

**What happened.** In a live run, audit-A and audit-B on the `audit` subscription received two copies of `quote-created-22042` at the same moment: the original and the relay's re-publish after the simulated crash. The consumer worked in three separate steps:
1. Check `ProcessedMessages`.
2. Do the work.
3. Insert the row.

Both consumers ran step 1 before either reached step 3, so both found nothing and both did the work. Only the second insert then failed, and "duplicate skipped" was logged after the work had already run twice. This is the check-then-act pattern, and it races.

**Fix: claim first, in one transaction.** `ProcessedMessageInbox.TryProcessOnceAsync` runs inside `CreateExecutionStrategy().ExecuteAsync`, like `AddWithOutboxAsync`:
1. `BEGIN TRAN`, then `INSERT ProcessedMessages (Subscription, MessageId)` and `SaveChanges` **before** any work. This insert is the real gate. A second consumer inserting the same key blocks on SQL Server's key lock until the first one finishes:
   - If the first commits, the second gets error 2627 or 2601. It rolls back, logs `duplicate … skipped`, completes the message, and does no work.
   - If the first rolls back, the second's insert succeeds and it does the work.
2. Deserialize the body and do the work inside the same transaction.
3. `COMMIT`, then `CompleteMessageAsync`, then log `handled`.
4. If deserialization or the work throws, roll back, so the claim disappears, and rethrow. The processor abandons the message, Service Bus redelivers it, and it is dead-lettered after `MaxDeliveryCount`, exactly as before.

The read-only `WasProcessedAsync` check is kept as a fast path for ordinary redeliveries, but it no longer decides anything.

The per-message logic moved into a scoped `QuoteEventHandler`, which uses no Service Bus types. The work step is injectable (`IQuoteCreatedWork`), so tests can make it slow or make it fail. `QuoteEventsConsumer.HandleAsync` now does three things: open a scope, call the handler, complete the message.

**New tests** (`ConsumerIdempotencyTests.cs`):
- `Handler_SameMessageTwiceInParallel_WorkRunsOnceAndOneRowExists`: two handlers run in parallel for the same (subscription, MessageId), with a work step that takes 1 second. The work runs exactly once, one call returns "duplicate", and exactly one row exists.
- `Inbox_SecondClaimWhileFirstInProgress_BlocksUntilCommitThenIsDuplicate`: no pre-check, so this tests the insert gate alone. The first claim stops inside its work. The second claim is still blocked 750 ms later. When the first commits, the second returns "duplicate" and never runs the work.
- `Handler_WorkThrows_ClaimRolledBack_LaterRunProcessesIt`: when the work throws, the exception reaches the caller and no row is left. The next delivery processes the message, and the one after that is skipped as a duplicate.
- `Handler_BadBody_ThrowsAndLeavesNoClaim`: a bad body throws `JsonException` and leaves no claim, so the dead-letter path is unchanged.
- `Inbox_SameMessageIdOnAnotherSubscription_IsNotADuplicate`: replaces the earlier `OutboxTests` inbox test.

**Trade-offs and things to check:**
- **The transaction stays open while the work runs** (1 second in the demo). A waiting consumer holds its Service Bus lock while it is blocked. That is fine for short work, but long work would need a lease or status column instead of a held transaction.
- **The work is only exactly-once if its writes go to the same database and transaction.** Side effects outside the database, such as an email, run once per successful claim. They can still repeat if the process crashes after the work but before the commit, because the claim rolls back and the message is redelivered. That is still at-least-once, just with a much smaller window.
- **Blocking reads.** Without read-committed snapshot (the test container doesn't use it), the fast-path SELECT can also block on an open claim and then see the committed row. On Azure SQL, where read-committed snapshot is on by default, it doesn't block and returns "not processed", and the insert gate decides. Both paths are correct.
- **If `EnableRetryOnFailure` is turned on later,** a transient error replays the whole block, claim and work together. That is safe because the claim was rolled back.
