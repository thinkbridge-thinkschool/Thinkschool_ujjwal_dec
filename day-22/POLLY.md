# Day 22 — Resilience with Polly

**Outbound dependency:** `AuthorBioStub` (day-12/AuthorBioStub, http://localhost:5190), a small local service with a chaos switch (`POST /chaos` with mode `ok`, `fail` or `slow`). QuotesApi calls it through a typed `AuthorBioClient` from `GET /api/authors/{name}/bio`.

## Resilience pipeline (`AuthorBioResilience.cs`, Microsoft.Extensions.Http.Resilience / Polly v8)

Outer to inner:

| Layer | Setting | Why it sits here |
|---|---|---|
| Bulkhead (concurrency limiter) | 10 in flight, queue 2 | Outermost, so a rejected call costs nothing (no timers, no retries, no breaker sample), and the limit covers a whole call including its retries |
| Total timeout | 5 s | One deadline for the caller, however many retries run underneath |
| Retry | 3 retries, 200 ms exponential backoff with jitter, **GET/HEAD only**, on 5xx, 408, connection errors and attempt timeouts (not 429) | Outside the breaker, so each try counts toward it; once the breaker is open, the next try is rejected and retry stops |
| Circuit breaker | opens at ≥ 50 % failures over ≥ 5 calls in 10 s, for 15 s | Counts failures for every method, because a failing POST also means the service is unhealthy |
| Attempt timeout | 1 s | Innermost, so each try has its own limit and a timed-out try is retried and counted as a failure |

```csharp
ShouldHandle = args => ValueTask.FromResult(IsIdempotent(args.Context) && IsTransient(args.Outcome)), // retry
private static bool IsIdempotent(ResilienceContext c) =>
    c.GetRequestMessage()?.Method is { } m && (m == HttpMethod.Get || m == HttpMethod.Head);
```

Responses: `200`; `502 downstream-failed` after all retries fail; `503` with reason `circuit-open`, `bulkhead-full` or `timeout`. No exception text is ever returned. All numbers come from `Resilience:AuthorBio:*` config. The Development-only `GET /dev/resilience` returns the breaker state and counters.

## Evidence (live run, logs: `api.log`, `stub.log`)

### b) Sustained failure → breaker opens (`b-calls.txt`)
| Time (IST) | Event |
|---|---|
| 15:57:45.32 | Normal call → 200 |
| 15:57:45.38 – 46.11 | Call 1: 4 tries, all 500 (`retry 1 of 3 in 152 ms`, `2 of 3 in 330 ms`, `3 of 3 in 236 ms`) → **502** in 0.77 s |
| 15:57:46.116 | **`AuthorBio breaker Opened for 15 s after HTTP 500`** (4 of 5 calls failed = 80 %) |
| Calls 2–15 | **503 in 5–14 ms.** The stub logged **nothing** from 15:57:46.110 to 15:58:01.694: calls were rejected without reaching it |
| 15:58:01.688 | **`HalfOpened: letting one trial call through`** (call 16) |
| 15:58:01.695 | The trial got a 500 → **`Opened`** again for 15 s |

`/dev/resilience`: `{"breakerState":"Open","calls":21,"retries":4,"opened":2,"halfOpened":1,"closed":0,"rejectedByBreaker":19}`

### d) Recovery: half-open → closed (`d-recovery.txt`)
Chaos set to `ok`, waited 16 s:
```
16:03:07.331 AuthorBio breaker HalfOpened: letting one trial call through
16:03:07.359 AuthorBio breaker Closed after HTTP 200
HTTP 200 in 0.06 s
```
`{"breakerState":"Closed",...,"opened":2,"halfOpened":2,"closed":1}`

### e) Slow downstream → timeout (`e-timeout.txt`)
With chaos `slow` at 3000 ms: 4 tries, each cut at ~1 s (the stub logs `caller gave up after 1021/997/993/997 ms`), retries in between, then **`503` with `"reason":"timeout"` after 4.85 s**. All 4 tries ended before the 5 s total deadline, so the last attempt timeout produced the 503.

### f) Bulkhead (`f-bulkhead.txt`)
`ab -n 60 -c 30` with chaos `slow` at 800 ms (under the 1 s attempt timeout, so calls hold their slot):

| Complete | Non-2xx (rejected) | p50 | p99 | `rejectedByBulkhead` | Breaker |
|---|---|---|---|---|---|
| 60 | **47** | 49 ms | 1665 ms | **47** | **Closed** |

Rejections came back in milliseconds, while queued calls waited up to about 1.7 s. Bulkhead rejections never reach the breaker, so it stayed closed.

## Tests
Build 0 warnings. Unit 111/111, integration 137/137 (22 new): GET retries then succeeds or fails; a non-GET is not retried; sustained failures open the breaker and later calls fail fast without reaching the handler; half-open, then one success closes it and one failure reopens it (FakeTimeProvider); a slow response hits the timeout; calls over the bulkhead limit are rejected; each outcome maps to its status code.

## What would break this
- **State is per instance:** every API instance has its own breaker and bulkhead. Two instances open at different times, and the real limit on the dependency is 10 × the number of instances.
- **One backoff delay runs before the first fast 503,** because a retry already scheduled is rejected only when it runs.
- **The stub is only a demo:** a real dependency may fail slowly or partly (for example 429s), which this pipeline treats as non-transient and does not retry.
- **A break duration that is too short** keeps hammering a dead service with trial calls; one that is too long keeps a recovered service blocked.
