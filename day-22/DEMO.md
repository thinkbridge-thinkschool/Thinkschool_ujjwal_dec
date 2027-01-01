# Day 22 demo: resilience with Polly (author bio service)

This demo shows the pipeline on `GET /api/authors/{name}/bio` working against a real, misbehaving downstream. You'll watch retries, the breaker opening, fast 503s, half-open, recovery, timeouts and the bulkhead.

Pipeline, outer to inner, with the default numbers from `appsettings.json` → `Resilience:AuthorBio`:

| Layer | Default | What it does here |
|---|---|---|
| bulkhead | 10 in flight, queue 2 | extra calls get an immediate 503 (`bulkhead-full`) |
| total timeout | 5 s | deadline for the whole call, retries included → 503 (`timeout`) |
| retry | 3 retries (4 tries), 200 ms exponential + jitter, GET/HEAD only | on 5xx, 408, connection errors, attempt timeouts |
| circuit breaker | opens at ≥ 50 % failures over ≥ 5 calls in 10 s, for 15 s | while open: 503 (`circuit-open`) without calling the stub |
| attempt timeout | 1 s | one try |

If all retries fail, the API returns 502 (`downstream-failed`).

Three terminals. Every command is copy-paste safe in zsh.

## Start

SQL Server must be running, as on previous days (the API migrates at startup).

**Terminal 1: stub** (http://localhost:5190). It logs one line per request it receives:

```bash
cd ~/thinkschool/day-12/AuthorBioStub
dotnet run
```

**Terminal 2: API** (http://localhost:5143, Development):

```bash
cd ~/thinkschool/day-12/QuotesApi
dotnet run --launch-profile http
```

The API logs JSON. To see only the resilience lines, start it like this instead:

```bash
dotnet run --launch-profile http | grep --line-buffered AuthorBio
```

Optional, for a quicker step d): `dotnet run --launch-profile http -- --Resilience:AuthorBio:BreakerBreakDuration=00:00:05`. Any `Resilience:AuthorBio:*` value can be overridden this way.

**Terminal 3:** all the commands below.

## a) Normal call

```bash
curl -s -w '\nHTTP %{http_code} in %{time_total}s\n' http://127.0.0.1:5143/api/authors/Ada/bio
```

Expected: `{"author":"Ada","bio":"Ada is a much-quoted author. ..."}` and `HTTP 200`.
Stub log: `GET /bio/Ada -> 200 in … ms (chaos: ok)`.

## b) Downstream fails: retries, then the breaker opens

```bash
curl -s -X POST http://127.0.0.1:5190/chaos -H 'Content-Type: application/json' -d '{"mode":"fail"}'; echo
```

Then 20 calls, one per second:

```bash
for i in {1..20}; do curl -s -o /dev/null -w "call $i: HTTP %{http_code} in %{time_total}s\n" http://127.0.0.1:5143/api/authors/Ada/bio; sleep 1; done
```

What to expect (times vary a little because of jitter):

| Call | Result | Why |
|---|---|---|
| 1 | `502` in ~1–1.5 s | 4 tries, all 500. Stub logs **4** `GET /bio/Ada -> 500` lines. 4 failures is below the minimum throughput of 5. |
| 2 | `503` in ~0.2 s | the 5th failure opens the breaker. Retry schedules one more try, which the open breaker rejects. Stub logs **1** line. |
| 3 … ~16 | `503` in a few ms | breaker open: **the stub logs nothing** |
| ~17 (15 s after opening) | `503` | the break ends. One trial call reaches the stub (**1** line), fails, and the breaker reopens. |
| rest | `503` in a few ms | open again |

API log lines to copy (the `@m` field):

```
AuthorBio retry 1 of 3 in … ms after HTTP 500
AuthorBio retry 2 of 3 in … ms after HTTP 500
AuthorBio retry 3 of 3 in … ms after HTTP 500
AuthorBio breaker Opened for 15 s after HTTP 500          <- call 2
AuthorBio retry 1 of 3 in … ms after HTTP 500             <- call 2's retry, rejected by the open breaker
AuthorBio breaker HalfOpened: letting one trial call through
AuthorBio breaker Opened for 15 s after HTTP 500          <- the trial failed
AuthorBio retry 1 of 3 in … ms after HTTP 500
```

Also copy the 20 `call N:` lines (the status codes and the drop to milliseconds) and the stub's lines with their timestamps. The gap in the stub log *is* the breaker working.

To see the response body of a fast 503:

```bash
curl -s http://127.0.0.1:5143/api/authors/Ada/bio; echo
```

→ `"status":503,"detail":"The author bio service is failing; calls are paused for a short while.","reason":"circuit-open"`. It has no exception text.

## c) Counters

```bash
curl -s http://127.0.0.1:5143/dev/resilience; echo
```

Expected after b): `"breakerState":"Open"`, `"calls":20` (plus any extra calls you made), `"retries":5` (3 in call 1, then 1 each in call 2 and the trial call), `"opened":2`, `"halfOpened":1`, `"closed":0`, `"rejectedByBreaker":19`. Copy the whole line.

## d) Recovery: half-open, then closed

```bash
curl -s -X POST http://127.0.0.1:5190/chaos -H 'Content-Type: application/json' -d '{"mode":"ok"}'; echo
sleep 16
curl -s -w '\nHTTP %{http_code} in %{time_total}s\n' http://127.0.0.1:5143/api/authors/Ada/bio
curl -s http://127.0.0.1:5143/dev/resilience; echo
```

Expected: `HTTP 200`. The API logs, in this order:

```
AuthorBio breaker HalfOpened: letting one trial call through
AuthorBio breaker Closed after HTTP 200
```

`/dev/resilience` then shows `"breakerState":"Closed"`, `"halfOpened":2`, `"closed":1`. If you still get a 503, the break has not ended yet: wait a few seconds and call again.

## e) Slow downstream: timeouts

```bash
curl -s -X POST http://127.0.0.1:5190/chaos -H 'Content-Type: application/json' -d '{"mode":"slow","delayMs":3000}'; echo
curl -s -w '\nHTTP %{http_code} in %{time_total}s\n' http://127.0.0.1:5143/api/authors/Ada/bio
```

Expected: after about **5 s**, `HTTP 503` with `"reason":"timeout"`. Each 1 s attempt times out and is retried, until the 5 s total deadline cuts off the last try.

- API log lines: `AuthorBio attempt timeout after 1000 ms` (3×), the retry lines `… after TimeoutRejectedException`, then `AuthorBio total timeout after 5000 ms (retries included)`.
- Stub log lines: `GET /bio/Ada -> caller gave up after ~1000 ms (chaos: slow)`, one per try.

Make only one call here. A second one within 10 s adds more timeout failures and opens the breaker, so you'd get a fast `circuit-open` instead. That is correct behaviour, but it's a different demo.

## f) Bulkhead: too many at once

First make sure the breaker is closed: wait at least 15 s after e), then set `ok` and check.

```bash
curl -s -X POST http://127.0.0.1:5190/chaos -H 'Content-Type: application/json' -d '{"mode":"ok"}'; echo
sleep 16
curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:5143/api/authors/Ada/bio
curl -s http://127.0.0.1:5143/dev/resilience; echo
```

Expected: `HTTP 200` and `"breakerState":"Closed"`.

Now make each call slow, but **below** the 1 s attempt timeout. That way calls succeed slowly and hold their bulkhead slot, instead of timing out and tripping the breaker:

```bash
curl -s -X POST http://127.0.0.1:5190/chaos -H 'Content-Type: application/json' -d '{"mode":"slow","delayMs":800}'; echo
ab -n 60 -c 30 http://127.0.0.1:5143/api/authors/Ada/bio
curl -s http://127.0.0.1:5143/dev/resilience; echo
```

Expected: 30 arrive at once. 10 run, 2 wait in the queue, and the rest get an immediate 503 (`bulkhead-full`).

Copy these `ab` lines:

- `Complete requests:` should be 60.
- `Non-2xx responses:` is the number of bulkhead rejections. It should equal `rejectedByBulkhead` in `/dev/resilience`.
- `Failed requests:` is **not** an error count here. `ab` counts any response whose size differs from the first one as "Length" failures, and 200 and 503 bodies differ. Use `Non-2xx responses` instead.
- `Requests per second:` and the `50%` / `99%` rows of "Percentage of the requests served within a certain time (ms)". Rejections come back in ms; successes take ~800 ms.

Also copy:

- `/dev/resilience`: `rejectedByBulkhead` (equal to Non-2xx) and `"breakerState":"Closed"`. Bulkhead rejections never reach the breaker, so they can't open it.
- API log: `AuthorBio bulkhead full (10 in flight, 2 queued): call rejected` (one per rejection).
- Stub log: only about `60 - Non-2xx` requests arrive.

Finally, back to normal:

```bash
curl -s -X POST http://127.0.0.1:5190/chaos -H 'Content-Type: application/json' -d '{"mode":"ok"}'; echo
```

## Evidence checklist

| Step | Copy |
|---|---|
| a | the 200 response and the stub log line |
| b | the 20 `call N:` lines; API `retry 1..3`, `breaker Opened`, `HalfOpened`, `Opened` again; stub log (4 + 1 + 1 lines and the silent gap) |
| c | the `/dev/resilience` JSON |
| d | `HTTP 200`; API `HalfOpened` then `Closed`; `/dev/resilience` with `Closed` |
| e | `HTTP 503 in ~5 s` with `reason: timeout`; API `attempt timeout` ×3 + `total timeout`; stub "caller gave up" lines |
| f | `ab`: Complete requests, Non-2xx responses, Requests per second, 50 %, 99 %; `/dev/resilience` `rejectedByBulkhead` and `breakerState` |

The counters reset when the API restarts.
