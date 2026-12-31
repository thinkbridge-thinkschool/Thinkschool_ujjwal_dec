# Day 21: HybridCache load test (GET /api/quotes)

Three runs against the same build: **before** (cache off), **after** (cache on), **stampede** (100 simultaneous requests on an empty cache).

- Target: `http://127.0.0.1:5143/api/quotes`. Use `127.0.0.1`, not `localhost`: `ab` can try IPv6 (`::1`) and fail.
- Tool: `ab` (Apache Bench), built into macOS.
- `/dev/metrics` and `/dev/metrics/reset` exist only when the API runs in Development (the `http` launch profile).

## 0. Preparation (once)

```bash
# Redis is up (L2). Prints "succeeded" if something is listening on 6379.
nc -z 127.0.0.1 6379 && echo "redis up"

# The list needs some rows, otherwise every run measures an empty page.
curl -s http://127.0.0.1:5143/api/quotes/count     # with the API running; aim for 10+ quotes
```

**Logging:** Development logs every SQL command (Debug) plus one line per request. Under load, the console then becomes the bottleneck and the "before" run looks worse than it really is. Every run below therefore starts the API with the same two overrides that turn this logging down. Keep them identical across runs. Set this in **Terminal 1** (the one that runs the API):

```bash
QUIET="--Serilog:MinimumLevel:Override:Microsoft.EntityFrameworkCore.Database.Command=Warning --Serilog:MinimumLevel:Override:Serilog.AspNetCore.RequestLoggingMiddleware=Warning"
```

## a) Before: cache off

Terminal 1 (API):

```bash
cd ~/thinkschool/day-12/QuotesApi
dotnet run --launch-profile http -- --Caching:QuotesListEnabled=false $QUIET
```

Terminal 2 (load):

```bash
URL=http://127.0.0.1:5143/api/quotes
ab -n 200 -c 10 $URL > /dev/null                 # warm-up (JIT, connection pool); not measured
curl -s -X POST http://127.0.0.1:5143/dev/metrics/reset; echo
ab -k -t 20 -c 50 $URL | tee before.txt
curl -s http://127.0.0.1:5143/dev/metrics; echo
```

Stop the API (Ctrl+C) when done.

## b) After: cache on

Terminal 1:

```bash
dotnet run --launch-profile http -- --Caching:QuotesListEnabled=true $QUIET
```

Terminal 2: the same steps.

```bash
ab -n 200 -c 10 $URL > /dev/null
curl -s -X POST http://127.0.0.1:5143/dev/metrics/reset; echo
ab -k -t 20 -c 50 $URL | tee after.txt
curl -s http://127.0.0.1:5143/dev/metrics; echo
```

Leave the API running for c).

## c) Stampede: cache on, empty cache, 100 at once

```bash
curl -s -X POST http://127.0.0.1:5143/dev/metrics/reset; echo   # zeroes counters AND clears the "quotes" tag
ab -n 100 -c 100 $URL | tee stampede.txt
curl -s http://127.0.0.1:5143/dev/metrics; echo
```

Expected: `"listRequests":100,"listFactoryRuns":1`. All 100 requests share a single database load. Without stampede protection you would see up to 100.

Optional, to see the L2 entry in Redis: `docker exec -it <redis-container> redis-cli --scan --pattern 'quotesapi:*'`

## What to copy from the `ab` output

From each `before.txt` / `after.txt` / `stampede.txt`:

| `ab` line | Example | Column |
|---|---|---|
| `Failed requests:` | `Failed requests:        0` | failed |
| `Requests per second:` | `Requests per second:    4321.00 [#/sec] (mean)` | requests/sec |
| Under `Percentage of the requests served within a certain time (ms)`, the `50%` row | `  50%     11` | p50 (ms) |
| Same block, the `99%` row | `  99%     38` | p99 (ms) |

Also note `Complete requests:`, which you need for the sanity check below. If `Failed requests` is not 0, copy the `(Connect: …, Receive: …, Length: …, Exceptions: …)` line under it as well. **Length** failures alone usually come from responses of different sizes (for example, a quote added during the run), not from errors. `Non-2xx responses:` (only printed if there were any) means real errors.

From `/dev/metrics`: `dbCommands`, `hitRate`. **DB commands/sec** = `dbCommands / 20` (the `-t 20` duration).

Sanity check: in the before run, `listRequests` ≈ `Complete requests` and `hitRate` = 0. In the after run, `listFactoryRuns` should be tiny. Expect about one miss per 30 s L1 window, plus one per reset.

## Results

| Run | requests/sec | p50 (ms) | p99 (ms) | failed | DB commands | DB commands/sec | hit rate |
|---|---|---|---|---|---|---|---|
| a) before (cache off) | | | | | | | |
| b) after (cache on) | | | | | | | |
| c) stampede (n=100, c=100) | | | | | | n/a | |

c) `listFactoryRuns` = ____ (expected 1)

## Notes

- Cache key: `quotes:list:v1:page={page}:size={size}`. `page` and `size` are the only query parameters the endpoint accepts. The bare URL is `page=1&size=10`.
- Expirations: 60 s in Redis (L2), 30 s in memory (L1). Every entry is tagged `quotes`. Creating or deleting a quote (and any future update or restore through `IQuoteRepository.UpdateAsync`) calls `RemoveByTagAsync("quotes")` after the commit.
- `listFactoryRuns` counts database loads of the list. With the cache off, every request is one, so `hitRate = 1 - listFactoryRuns / listRequests` is 0.
- `dbCommands` counts every SQL command the app sends, not only list queries. Don't create quotes during a run.
