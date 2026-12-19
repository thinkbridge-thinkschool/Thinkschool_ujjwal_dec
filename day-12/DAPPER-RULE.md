# When to drop from EF to Dapper

## What I measured (GET /api/collections/1/view, 10 quotes)
Same machine, bombardier -c 5 -d 30s -t 120s, EF command logging off, run in both orders.

| | EF run1 | EF run2 | Dapper run1 | Dapper run2 |
|---|---|---|---|---|
| p50 | 2.19 ms | 2.17 ms | 1.86 ms | 1.84 ms |
| p99 | 8.16 ms | 6.40 ms | 5.60 ms | 5.65 ms |
| Req/sec | 1,952 | 2,056 | 2,382 | 2,403 |

SQL side (ef-vs-dapper-sql.txt): both statements do the same work, 34 logical reads each
(Quotes 30, CollectionItems 2, Collections 2). The ~0.3 ms gap is .NET overhead
(EF's query pipeline and materialization), not the database.

## The rule
Start with EF, always: it gives you the query filter (soft delete), change tracking for writes,
migrations, and refactor-safe LINQ. Drop to Dapper only for a read path that is already
a projection with AsNoTracking, already has the right index, runs very often, and where a
profiler shows EF's own overhead (not the SQL) is a real share of the time, roughly 15–20%
here. Never use Dapper for writes that go through an aggregate, and never use it to fix
a slow query: if the SQL is slow, fix the SQL or the index first (Day 11: an index gave
424x; Dapper gave ~1.2x). When you do use Dapper, re-write every EF query filter by hand
(here IsDeleted = 0) and keep a test that compares its output with the EF version.