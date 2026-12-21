# Day 13 Task 1: verification log

App: `day-13/quotes-web` (Angular 21, standalone, zoneless), built by Claude Code from `brief.md`.
Real API: Week-1 QuotesApi on http://localhost:5143, `GET /api/quotes?page=1&size=50`,
fields `id, author, text, createdAt, isDeleted, ownerId`. Local DB trimmed to 200 quotes.
Angular dev server on http://localhost:4200, `/api` proxied to the API (proxy.conf.json).

## States and edges I exercised

| # | What I did | What I saw | Screenshot |
|---|---|---|---|
| 1 | Opened the page | "50 of 50 quotes", list rendered | verify-1-loaded.png |
| 2 | Checked Ada Lovelace's time (API sends `2026-12-10T11:01:40.163872`, UTC) | Dec 10, 2026, 4:31:40 PM (correct IST) | verify-1-loaded.png |
| 3 | Typed `ada` | "1 of 50 quotes"; console logged a=50, ad=30, ada=1 (effect ran on every keystroke) | verify-2-search-ada.png, verify-4-console-zoneless.png |
| 4 | Typed `zzzz` | "0 of 50 quotes", `No quotes match "zzzz".`, no empty list | verify-3-no-match.png |
| 5 | Ran `window.Zone` in the console | `undefined`: zone.js is not loaded | verify-4-console-zoneless.png |
| 6 | Temporarily loaded page 1000 (past the last page) | "0 of 0 quotes", `No quotes yet.` | verify-5-empty.png |
| 7 | Temporarily loaded size 101 (API limit is 100) | `The API returned 400: size must be between 1 and 100.` | verify-6-400.png |
| 8 | Stopped the API and refreshed | `Could not reach the API. Is it running on http://localhost:5143?` | verify-7-api-down.png |

**computed() updating from each signal** (first console lines after load):
```
[quotes] search="" count=0     <- component created, quotes signal still empty
[quotes] search="" count=50    <- API data arrived, quotes signal changed (search unchanged)
[quotes] search="ad" count=30  <- search signal changed (quotes unchanged)
```
Both inputs of `filtered = computed(quotes, search)` drive the count, and the page re-rendered
with no zone.js, because the data lives in signals.

## Bugs and wrong assumptions I caught and made the agent fix

1. **createdAt timezone (wrong assumption about my API).** The agent treated `createdAt` as an ISO string
   with a timezone. My API actually sends it without one (`2026-12-10T11:01:40.163872`) although the value is UTC,
   so the browser read it as local time and showed 11:01 AM instead of 4:31 PM (5.5 h off).
   Fix: `asUtc()` in QuoteService appends `Z` only when there is no timezone, plus a unit test (agent-fix.md).
2. **Wrong message when the API is down (wrong assumption about the proxy).** The agent mapped "API down" to
   HTTP status 0. Behind the dev proxy the browser never sees 0: the proxy answers 500 with no body, so the page said
   `The API returned 500: Internal Server Error.` although the API returned nothing. Fix: status 0/502/503/504 or a
   5xx without a ProblemDetails title means unreachable (agent-fix-2.md, check 8).
3. **400 message.** It showed the generic title with a double full stop (`...occurred..`) and hid the real reason.
   Now it shows the first entry of ProblemDetails `errors` (agent-fix-2.md, check 7).
4. **Empty states.** An empty API result showed `No quotes match "".` and still rendered an empty `<ul>`.
   Now `@if` / `@else if` / `@else` separates "No quotes yet", "No quotes match" and the list (agent-fix.md, checks 4 and 6).
5. **Stray router.** `provideRouter(routes)` with an empty, unused `app.routes.ts`. Removed (agent-fix.md).

Already correct from the first pass: `inject()` everywhere (no constructor injection), no NgModule,
`@for (...; track q.id)`, no `*ngIf` / `*ngFor` / `ngModel`, field names match the API exactly.
Build passes; 10 unit tests pass (`npm test -- --watch=false`).

## Known limitation

Search filters only the 50 quotes loaded from page 1, in the browser. A quote on a later page is reported as
"No quotes match" even though it exists. The real fix is a server-side `search` parameter on `GET /api/quotes`.

Trade-off: a real API 500 with no body would also show "Could not reach the API".

## What would break if the API contract changed

- Renaming a field (`text` to `body`, `author` to `authorName`): TypeScript would not notice, because the
  interface is only a compile-time shape. The list would show empty text and search would throw on
  `undefined.toLowerCase()`.
- Changing the response from an array to a paged object (`{ items, total }`): `quotes.map` in the service
  would fail and the page would go to the error state.
- Making `GET /api/quotes` require a token: every load would get 401 and show "The API returned 401".
- Adding a timezone to `createdAt`: safe, because `asUtc()` leaves values that already have one alone.
- Lowering the `size` limit below 50: the first load would get 400.
