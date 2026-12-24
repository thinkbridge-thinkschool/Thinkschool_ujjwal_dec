# Day 16 Task 1 — Verification log

## Real API this is built on (day-12/QuotesApi/QuoteEndpoints.cs)
- List: GET /api/quotes?page=N&size=N → array of {id, author, text, createdAt, ownerId}
- Detail: GET /api/quotes/{id:int} (line 34) → one quote, or 404 problem+json
- Route param: /quotes/:id = the "id" field from the list

## Route config, guard, detail route
- Home eager; login, create (signal + reactive) and detail use loadComponent (lazy).
- /quotes/new*: canMatch authMatchGuard + canActivate authGuard → /login?returnUrl=...
- /quotes/:id: canActivate canonicalQuoteIdGuard; page validates id (1..2147483647).
- withViewTransitions: shared name quote-text-{id} on the clicked card and the detail quote; off under reduced motion; normal navigation where unsupported.

## States checked in the browser (Firefox, Network tab)
| Check | Result | Evidence |
|---|---|---|
| Lazy detail chunk | chunk-4HX676HL.js + quote-detail-page load only after clicking Open | stale-cache-404.png |
| Guard redirect (logged out) | /quotes/new → login page "Please log in to continue."; only the login chunk loads, the create chunk does not | guard-redirect.png |
| Guard pass | after login, back on /quotes/new; create chunk chunk-LFZBDFUY.js + @angular/forms load only now | guard-pass.png |
| Invalid param | /quotes/abc and /quotes/2147483648 → "not a valid quote id", no API call | param-invalid-abc.png, param-invalid-too-large.png |
| Valid but missing | /quotes/2147483647 → GET 404 → "This quote no longer exists." | param-missing-404.png |
| Deleted while cached | quote deleted in tab B, opened from stale list in tab A → GET /api/quotes/22024 404 → "This quote no longer exists." (cache does not show deleted text) | stale-cache-404.png |
| Contract | 21/21 against the live API | contract-test-output.txt |

## Bug caught: /quotes/007 rejected although the API accepts it
- Agent's rule: ^[1-9]\d{0,9}$, so "007" showed '"007" is not a valid quote id.' with no request (param-007.png).
- Real API: GET /api/quotes/007 → 200 {"id":7,"author":"Tester 5","text":"App Insights quote 5",...}, same as /api/quotes/7 (bug-007-curl.txt). The {id:int} constraint parses with int.TryParse, so leading zeros are valid.
- Fix: leading zeros accepted up to Int32.MaxValue; a guard redirects /quotes/007 → /quotes/7 (replaceUrl), so URL, heading, GET /api/quotes/7 and quote-text-7 all match. Contract tests pin the backend's parsing (leading zeros, +7, spaces accepted; 1.5, 0x7, 02147483648 rejected) (fix-007.png).

## What breaks if the detail route or id field changes
- Detail moves (e.g. /api/quotes/by-id/{id}) → every detail page shows 404 "no longer exists"; contract test d fails.
- id becomes a GUID/string → parseQuoteId rejects every real id ("not a valid quote id"), and links/transition names built from numbers break.
- int → long → ids above 2147483647 are wrongly rejected by the frontend; contract tests g/i fail.

Unit tests 236 → 312, build OK, detail page is its own lazy chunk.