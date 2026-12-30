# Day 20 — Transactional outbox

**Problem (from Day 19):** `POST /api/quotes` saved the quote and then published to Service Bus as two separate steps. If the app crashed between them, or Service Bus was down, the quote existed but its event was lost.

**Fix:** write the domain change and an outbox row in **one EF transaction**. A relay publishes the row later and marks it sent. Delivery becomes at-least-once, and the consumer is made idempotent with a DB-backed claim.

## Outbox table + write path

`OutboxMessages`: `Id` (identity), `MessageId` (unique, `quote-created-{id}`), `Type`, `Payload` (JSON), `CreatedAt`, `SentAt` (null = not sent yet, filtered index `WHERE SentAt IS NULL`), `Attempts`, `LastError`.

`QuoteRepository.AddWithOutboxAsync`, wrapped in the EF execution strategy:
```
BEGIN TRANSACTION
  INSERT quote        -> gets its Id (not committed yet)
  INSERT outbox row   -> MessageId quote-created-{id}
COMMIT                -> both rows become visible together, or neither does
```
The endpoint no longer calls Service Bus. It returns `201` once the commit succeeds.

## Relay

`OutboxProcessor.ProcessBatchAsync`, called every 2 s by the `OutboxRelay` BackgroundService (in a fresh scope):
```
load up to 20 rows WHERE SentAt IS NULL ORDER BY Id
for each row:
  publish to topic quote-events with the row's MessageId
    fail -> Attempts++, LastError, row stays unsent, next row
  SentAt = now, save          <- only AFTER a successful publish
```
The relay only runs when `ServiceBus:Namespace` is set. With the no-op publisher it would mark rows sent and lose them.

## Idempotent consumer (claim-first)

`ProcessedMessages` has a primary key on (`Subscription`, `MessageId`). This replaces Day 19's in-memory store, so it survives restarts and works across instances.

`ProcessedMessageInbox.TryProcessOnceAsync`:
```
BEGIN TRANSACTION
  INSERT ProcessedMessage (claim)    <- a second consumer blocks here
    unique-key error 2627/2601 -> ROLLBACK, "duplicate skipped", no work
  do the work
    throws -> ROLLBACK (claim released) -> abandon -> retry / DLQ after 3
COMMIT
complete the Service Bus message
```

## Crash scenarios tested (live, Azure Service Bus, Development only)

Crash switches, default false and ignored outside Development: `Outbox__SimulatePublishFailure`, `Outbox__SimulateCrashAfterPublish` (FailFast after publish, before `SentAt` is saved).

### A. Publish fails → nothing lost (`a-publish-fails.log`, `a-recovery.log`)
| Time (UTC) | Event |
|---|---|
| 04:59:17 | `Created quote 22041 ... with outbox message`, `201` returned |
| 04:59:17 – 05:04:05 | `Outbox publish failed for quote-created-22041`, attempts 1 → 145; row stays unsent |
| 05:04:52 | App restarted with the switch off |
| 05:07:58 | `Outbox published quote-created-22041` |
| 05:07:59 | `[audit-B] handled quote 22041`, `[notifications-A] handled quote 22041` |

### B. Crash after publish, before marking sent → not lost, work not duplicated (`b2-crash.log`, `b2-restart.log`)
| Time (UTC) | Event |
|---|---|
| 06:12:14 | `Created quote 22043 ... with outbox message` |
| 06:12:15 | `SIMULATED CRASH after publishing quote-created-22043, before SentAt was saved` |
| 06:17:43.002 | After restart: `Outbox published quote-created-22043` (same MessageId again = at-least-once) |
| 06:17:43.02 | audit-A and notifications-A receive the original copy (delivery 2) |
| 06:17:43.59 | audit-B receives the re-published copy (delivery 1) while audit-A's claim is still open, and blocks |
| 06:17:44.19 | audit-A commits; audit-B gets the unique-key error → `duplicate skipped`, **no work** |
| 06:17:44.35 | `[audit-A] handled`, `[notifications-A] handled` |
| 06:17:44.47 | `[notifications-A] duplicate quote-created-22043 skipped` |

**Result:** exactly one `handled` per subscription. The EF `DbUpdateException` log line at 06:17:44.189 is the rejected duplicate claim, which is expected.

### Race found by the first run of B (`b-restart.log`, quote 22042)
The first version checked first and inserted after the work (check-then-act). audit-A and audit-B both checked at the same moment, found nothing, and **both did the work**. Only the second INSERT failed, after its work had already run. The fix is the claim-first transaction above, plus a parallel test that asserts the work runs once.

## Tests
Build 0 warnings. Unit 71/71, integration 92/92. New tests:
- POST writes the quote plus one unsent outbox row.
- A failing publisher leaves the row unsent with Attempts 1; a later run sends it.
- A crash after publish makes the next run publish the same MessageId again.
- Two handlers in parallel on the same message: the work runs once and there is exactly one ProcessedMessage row.
- A second claim blocks while the first is open.
- Work that throws leaves no claim, and the next delivery processes the message.
- A bad body leaves no claim.
- The same MessageId on another subscription is not a duplicate.

## What would break this
- **No retry limit or backoff:** a row that always fails is retried every 2 s forever (145 tries in about 5 minutes in test A).
- **Outside side effects are not exactly-once:** only work inside the same DB transaction is. An email sent before a crash, but whose commit never happened, is sent again.
- **Long work holds the claim transaction (and its lock) open.** It would need a lease or status column instead.
- **Two API instances run two relays,** which can publish the same row twice. Consumers dedupe it, but the work is wasted. Locking the rows (`UPDLOCK, READPAST`) would fix it.
- **Nothing cleans old sent rows or ProcessedMessages,** so both tables grow forever.
- **Local only:** the first publish after startup took about 3 minutes, because `DefaultAzureCredential` tries other credentials before the Azure CLI. `AzureCliCredential` in Development would avoid that.
