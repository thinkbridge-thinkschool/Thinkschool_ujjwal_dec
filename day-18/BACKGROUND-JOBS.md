# Day 18 Task 1 — Background jobs

## What I built (day-12/QuotesApi)
Slow work moved off the request thread. `POST /api/quotes` saves the quote, puts its id on a queue and returns 201 at once. A `BackgroundService` drains the queue one item at a time.

```
POST /api/quotes → save quote → queue.EnqueueAsync(id) → 201 (≈0.1 s)
                                      │
                                      ▼
                    QuoteCreatedWorker (BackgroundService)
                    read id → new DI scope → load quote → slow work (5 s demo) → log
```

| File | Role |
|---|---|
| `QuoteCreatedQueue.cs` | Bounded `Channel<int>` (capacity 100, `FullMode.Wait`): one in-memory queue for the whole app (registered as a singleton) |
| `QuoteCreatedWorker.cs` | `BackgroundService`: `await foreach` over the queue, a new `IServiceScope` per job (the repository and DbContext are scoped, the worker is not), 5 s `Task.Delay` as the demo slow work |
| `ServiceExtensions.cs` | `AddSingleton<QuoteCreatedQueue>()` + `AddHostedService<QuoteCreatedWorker>()` |
| `QuoteEndpoints.cs` | POST enqueues the new quote's id after it is saved |

## How it shuts down cleanly
On Ctrl+C (or a new deploy), the host cancels `stoppingToken`. The worker passes that token to `ReadAllAsync`, `GetByIdAsync` and `Task.Delay`, so the current wait stops at once. The worker catches `OperationCanceledException` only when `stoppingToken` is cancelled, logs how many items were left, and returns. No crash, no unhandled exception.

## Evidence (worker-run.log)
**Request returns at once, work happens after:**
- `curl POST /api/quotes` → `HTTP 201` in 0.135 s
- `04:45:24.58 Processing quote 22030` → `04:45:29.60 Finished quote 22030 by "Worker test"` (5 s, outside the request)

**Queue drains one at a time:** 22031 → 22032 → 22033, about 5 s apart, while all three requests had already returned 201.

**Graceful shutdown mid-job:**
```
04:57:12.39  Processing quote 22034
04:57:13.88  Application is shutting down...          (Ctrl+C)
04:57:13.89  QuoteCreatedWorker stopping, 2 item(s) left in the queue
```
The worker stopped 11 ms after the shutdown signal. Quote 22034 never logged "Finished": its job was cancelled cleanly.

Tests: unit 67/67, integration 82/82 (no existing test broke).

## IHostedService vs BackgroundService vs Hangfire
| | IHostedService | BackgroundService | Hangfire |
|---|---|---|---|
| What it is | Interface: StartAsync + StopAsync | Base class over IHostedService: one ExecuteAsync(stoppingToken) loop | Library: jobs stored in a database, with a dashboard |
| Good for | Short start/stop work (warm-up, flush on stop) | A long-running loop, like draining an in-memory queue | Scheduled (cron) jobs, retries, jobs that must survive a restart, many servers |
| Jobs after a restart | — | Lost (the queue is in memory) | Kept and run again |

**When Hangfire over a hosted service:** when a job must not be lost on restart or deploy, needs retries or a schedule, or must run once across several servers.

## What would break this
The queue lives in memory: on a restart or deploy, the job in progress and everything still queued are lost. In my shutdown test, quotes 22034–22036 were saved but their background jobs never ran.
