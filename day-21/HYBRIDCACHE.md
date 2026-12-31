# Day 21 — HybridCache + stampede protection on GET /api/quotes

## Cache wiring (day-12/QuotesApi)

| Piece | Where | What it does |
|---|---|---|
| HybridCache | `ServiceExtensions.cs` | L1 in-memory (30 s) + L2 Redis (60 s). Redis is added only when `Redis:Configuration` is set (`localhost:6379` in `appsettings.Development.json` only), so tests and Azure fall back to L1 |
| Hot read | `QuoteListCache.GetPageAsync` | `cache.GetOrCreateAsync("quotes:list:v1:page={page}:size={size}", LoadAsync, tags: ["quotes"])`. The key holds every query parameter the endpoint accepts. `v1` lets a future shape change start from fresh keys |
| Stampede protection | HybridCache itself | Concurrent callers for the same key share **one** factory run. The factory opens its own DI scope (and DbContext), because one run serves many requests |
| Invalidation | `QuoteRepository` → `QuoteListCache.InvalidateAsync` | `RemoveByTagAsync("quotes")` after each create, delete or update, only **after** the DB commit. If the invalidation fails, it logs a warning and the write still succeeds; worst case the entry expires on its own |
| Switch | `Caching:QuotesListEnabled` | Same build with the cache off, for the "before" run |
| Input bounds | `QuoteEndpoints.cs` | `size` outside 1–100 returns 400 before the cache, so `size` cannot be used to flood the cache with keys |
| Measurement (Development only) | `DevMetrics.cs` | An EF `DbCommandInterceptor` counts SQL commands; counters track list requests and factory runs. `GET /dev/metrics`, `POST /dev/metrics/reset` |

## Load test (`ab`, 50 concurrent, ~20 s, against http://127.0.0.1:5143/api/quotes, 237 quotes in the DB)

Raw output: `before.txt`, `after.txt`, `stampede.txt` and the matching `*-metrics.json`. SQL and request logging were turned down to Warning in both runs.

| Run | Requests | Failed | Req/sec | p50 | p99 | DB commands | DB queries/sec | List DB loads | Hit rate |
|---|---|---|---|---|---|---|---|---|---|
| Before (cache off) | 16,148 | 0 | 660.8 | 30 ms | 130 ms | 16,168 | ~662 | 16,149 | 0 % |
| After (cache on) | 16,156 | 0 | 607.3 | **17 ms** | **43 ms** | **18** | **~0.7** | **1** | **99.99 %** |
| Stampede (n=100, c=100, empty cache) | 100 | 0 | n/a | 23 ms | 68 ms | **1** | n/a | **1** | 99 % |

- **DB load:** from one query per request (about 662/s) to **one list query for the whole 26.6 s run**. The 18 remaining commands in the "after" run are the Day 20 outbox relay polling every 2 s plus startup queries; the "before" run had the same 19 extra on top of its 16,149 list loads.
- **Latency:** p99 dropped from 130 ms to 43 ms (3× lower), and p50 from 30 ms to 17 ms.
- **Stampede:** 100 requests at once on an empty cache made `listFactoryRuns = 1` and `dbCommands = 1`. Without stampede protection, all 100 would have missed and queried the DB.
- **Requests/sec did not rise (660 → 607).** `ab` is single-threaded and ran on the same laptop as the API, so the client was the limit, not the server (50 connections at 17 ms could carry about 2,900 req/s). Latency and DB load are the meaningful signals in this test.

## L2 (Redis) proof
```
$ docker exec quotes-redis redis-cli --scan --pattern 'quotesapi:*'
quotesapi:__MSFT_HCT__quotes                 <- tag record used by RemoveByTagAsync
quotesapi:quotes:list:v1:page=1:size=10      <- the cached list page
$ docker exec quotes-redis redis-cli ttl 'quotesapi:quotes:list:v1:page=1:size=10'
60
```

## Tests
Build 0 warnings. Unit 95/95, integration 131/131 (8 new):
- A second identical call does not hit the DB.
- Different query parameters use different entries.
- Create, update and delete make the next list call return fresh data. Turning invalidation off made 4 of these fail.
- 100 concurrent calls on an empty cache run the factory exactly once.
- With the cache off, every call hits the DB.

## What would break this
- **Stampede protection is per app instance.** Two API instances that miss at the same moment each query the DB once. L2 then helps, but it does not lock across instances.
- **`page` has no upper bound,** so many distinct pages create many small entries (they expire in 30–60 s).
- **`ownerId` is in the public list response** (it was already) and is now also stored in Redis.
- **A failed invalidation** leaves the list stale for up to 60 s.
- **L1 is per instance:** after a write on instance A, instance B can serve its old L1 copy for up to 30 s unless the tag invalidation reaches it through L2.
