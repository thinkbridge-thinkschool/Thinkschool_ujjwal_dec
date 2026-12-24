# Day 13 Task 2: verification log (quotes list + detail)

App: `day-13/quotes-web`, extended by Claude Code from `brief-2.md`.
Real API (Week-1 QuotesApi, http://localhost:5143, proxied as /api):
- `GET /api/quotes?page=1&size=50` for the list
- `GET /api/quotes/{id}` for the detail (anonymous; 404 when missing or soft-deleted)
- fields `id, author, text, createdAt` (UTC, sent without a timezone), `isDeleted, ownerId`

## States and edges I exercised in the browser

| # | What I did | What I saw | Screenshot |
|---|---|---|---|
| B | Clicked a quote | Item highlighted; detail shows text, author, created, id, owner (e.g. "Traces show where time goes.", Grace Hopper, Id 2) | detail-b-loaded.png |
| E | Soft-deleted quote 3 in SQL (`UPDATE Quotes SET IsDeleted = 1 WHERE Id = 3`) after the list loaded, then clicked it | Detail: "This quote no longer exists." (restored the row afterwards) | detail-e-404.png |
| F | Stopped the API, then clicked another quote | Detail: "Could not reach the API. Is it running on http://localhost:5143?"; the list stayed as it was | detail-f-api-down.png |
| D | Tried the race by hand with Firefox GPRS throttling: clicked quotes in quick succession | Not reproducible: each 130-143 byte response finished in ~0.5 s, before the next click; requests 2, 4, 5 all returned 200 and the panel always showed the last click | detail-d-gprs-attempt.png |

## Race and loading: proven with the tests, by breaking them on purpose

The detail view loads with `toObservable(quoteId).pipe(switchMap(...))`: selecting B unsubscribes from A's request,
so a late answer for A has nowhere to go. Since I couldn't reproduce the race by hand, I made Claude Code swap
`switchMap` for `mergeMap` and run the tests (agent-race-proof.md, race-mergemap.txt, race-switchmap.txt):

| Run | Result |
|---|---|
| `mergeMap` (bug on purpose) | 3 failed, 33 passed. A's late answer replaced B (`expected 1 to be 2`); A was still being listened to after B was selected; A's late 404 replaced B with "This quote no longer exists." |
| `switchMap` restored | 36 passed (36); file byte-for-byte identical to before |

The race tests also cover the loading state ("select A, select B, answer A first: still loading B, then shows B"),
and the idle state is covered by the "Select a quote" test.

## Things I caught the agent getting wrong, and made it fix

1. **A claim without evidence.** The first reply said "The git diff for the TypeScript and HTML files is above",
   but no diff was shown for the changed files. I made my own diff (`git add -N` + `git diff`, 690 lines, agent-diff-2.txt).
2. **A hidden `any`.** api-error.ts read the response body with `err.error as ProblemDetails`, a cast that trusts the
   server's JSON without checking it. If `errors` were a string or an array of objects, `.trim()` would throw while
   building the error message. Fixed with `readProblemDetails(value: unknown)`, which checks each field and drops only
   the bad ones; no `as` casts on the body (agent-fix-2-1.md, api-error.spec.ts).
3. **A swallowed error.** For any non-HTTP error the detail view showed "Something went wrong..." and the real error
   was lost. It now calls `console.error(err)` first, with a test.
4. **My own brief was contradictory**, and the agent flagged it instead of guessing: I asked it to reject a malformed
   body and also to fall back to its title. I chose "keep the good fields", because the strict version would turn a
   real API 500 into "Could not reach the API".
5. The agent admitted its own slip during the race proof: its first replace also changed a comment, which it put back
   before running the tests.

Accepted after review: `event.target as HTMLInputElement` in the search box handler (a standard DOM cast; the
element is always an input).

Build passes; 36 unit tests pass (`npm test -- --watch=false`).

## Known limitations

- **Stale list:** after quote 3 was soft-deleted, the list still showed it (the list loads once); only the detail call
  found out it was gone.
- The search still filters only the 50 quotes from page 1.
- A real API 500 with no body at all would show "Could not reach the API".

## What breaks if the Week-1 API contract changes

- `GET /api/quotes/{id}` returning 410 or 200 + `isDeleted: true` for deleted quotes instead of 404: the detail would
  show a generic error or the deleted quote instead of "This quote no longer exists."
- Renaming `text`, `author` or `ownerId`: no compile error (the `Quote` interface is build-time only); the detail
  shows blank fields.
- Changing `id` to a string or GUID: `selectedId` is `number | null` and the URL is built from it, so selection and the
  race tests' assumptions break.
- Making GET require a token: every click shows "The API returned 401."
