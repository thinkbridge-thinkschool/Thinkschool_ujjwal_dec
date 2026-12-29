# Day 19 — Azure Service Bus: topics, competing consumers, idempotency, DLQ

## What was built (day-12/QuotesApi)

| Piece | File | What it does |
|---|---|---|
| Publisher | `QuoteEventPublisher.cs` | After `POST /api/quotes` succeeds, sends a `QuoteCreated` message to topic `quote-events`. `MessageId = quote-created-{id}`, JSON body `{quoteId, author, text}` |
| Consumer | `QuoteEventsConsumer.cs` | `BackgroundService` around `ServiceBusProcessor`. `AutoCompleteMessages = false`: a message is completed only after the work finishes |
| Idempotency | `ProcessedMessageStore` | Key = `subscription:MessageId`. If the key was already processed, the message is logged as "duplicate skipped" and completed without redoing the work. The key is marked **after** the work, so a failure mid-way is retried instead of skipped |
| Registration | `ServiceExtensions.cs` | Only when `ServiceBus:Namespace` is set. 3 consumers via `AddSingleton<IHostedService>(factory)`: `audit-A` and `audit-B` on `audit` (competing consumers), `notifications-A` on `notifications`. Otherwise a `NoOp` publisher, so tests and local runs need no Azure |
| Auth | `DefaultAzureCredential` | No connection string. Local login uses `az login` plus the **Azure Service Bus Data Owner** role on the namespace |

Azure (rg-quotes-prod, eastasia): namespace `sb-quotes-ujjwal` (Standard), topic `quote-events`, subscriptions `audit` and `notifications`, both with `max-delivery-count 3`.

## Evidence

Full log: `sb-run.log`. DLQ screenshot: `dlq-audit.png`.

### 1. Fan-out + competing consumers (4 quotes posted, all `201`)

| Message | audit | notifications |
|---|---|---|
| quote-created-22037 | audit-B | notifications-A |
| quote-created-22038 | audit-A | notifications-A |
| quote-created-22039 | audit-B | notifications-A |
| quote-created-22040 | audit-A | notifications-A |

- Every subscription got its own copy of every message (fan-out).
- Inside `audit`, each message went to exactly one of A/B (2–2 split). None was processed twice.
- After the run: `audit 0 active / 0 dlq`, `notifications 0 active / 0 dlq`.

### 2. Duplicate skipped

`quote-created-22037` was sent again from the Portal Service Bus Explorer:
```
[audit-B] audit duplicate quote-created-22037 skipped
[notifications-A] notifications duplicate quote-created-22037 skipped
```

### 3. Poison message → DLQ

Body `this is not json`, MessageId `poison-1`:
```
audit-A  received poison-1 (delivery 1) -> JSON error
audit-B  received poison-1 (delivery 2) -> JSON error
audit-A  received poison-1 (delivery 3) -> JSON error
(same 3 deliveries on notifications-A)
```
```
Name           Active    Dlq
audit          0         1
notifications  0         1
```
Portal (audit → Dead-letter): `deliveryCount 3`, `DeadLetterReason: MaxDeliveryCountExceeded`, "Message could not be consumed after 3 delivery attempts."

Even the retries were shared between the competing consumers (A → B → A).

### 4. Clean shutdown (Ctrl+C)
```
07:39:25.388 Application is shutting down...
07:39:25.535 [notifications-A] notifications stopped
07:39:25.634 [audit-B] audit stopped
07:39:25.740 [audit-A] audit stopped
07:39:25.743 QuoteCreatedWorker stopping, 0 item(s) left in the queue
```

### Tests
Build 0 errors. Unit 67/67, integration 82/82. Service Bus is disabled in the test factory (`ServiceBus:Namespace = ""`).

## What would break this

- **The processed-ID store is in memory.** After a restart, or across two app instances, a redelivered message would be processed again. In production this should be a DB table with a unique key on `subscription + MessageId`.
- **DB save and publish are not atomic.** If the app crashes after saving the quote but before sending, the event is lost. The fix is the outbox pattern.
- **DLQ messages just sit there.** Nobody is alerted and nothing replays them. That needs an alert on DLQ count and a re-send step after the bug is fixed.
- **`AddHostedService<T>()` three times registers only one consumer**, because the same type is deduped. That is why we used `AddSingleton<IHostedService>(factory)`.
- Piping `dotnet run` through `tee` or `grep` hides the shutdown logs, because Ctrl+C kills the pipe first.

## Cleanup
Delete the namespace after review to save credits:
`az servicebus namespace delete -g rg-quotes-prod -n sb-quotes-ujjwal`
