# Day 15 Task 1 — Verification log

## Real API contract (day-12/QuotesApi, pinned in contract/quotes-api.contract.spec.ts)
| Call | Real response | Source |
|---|---|---|
| GET /api/quotes?page=1&size=3 | 200, JSON array (max 3) of {id, author, text, createdAt, ownerId} | QuoteEndpoints.cs, Quote.cs |
| GET /api/quotes?page=0 | 400 application/problem+json, errors.page = ["page must be 1 or greater."] | QuoteEndpoints.cs:13 |
| GET /api/quotes?size=101 | 400 ValidationProblemDetails, errors.size | QuoteEndpoints.cs:14 |
| GET /api/quotes/999999999 | 404 problem+json | QuoteEndpoints.cs:35 |
| POST /api/auth/login (blank) | 400 ValidationProblemDetails | AuthEndpoints.cs:21-25 |
| POST /api/quotes (no token) | 401 | QuoteEndpoints.cs:28 |

`npm run test:contract` → 6/6 passed, before any UI change and again after (contract-test-output.txt).

## Interceptors
Order: [errorInterceptor, retryInterceptor, authInterceptor].
- auth: Bearer only on /api/*, re-read on every retry.
- retry: only GET/HEAD, only on status 0 / 502 / 503 / 504 / proxy 500 without ProblemDetails; max 2 retries, 300 ms then 600 ms; never 4xx, never POST/PUT/PATCH/DELETE.
- error: HttpErrorResponse → typed AppError {kind, status, message, fieldErrors}.

Unit tests: 182 → 236, all pass. Build OK.

## States checked in the browser (Firefox, Network tab)
| State | How | Result | Evidence |
|---|---|---|---|
| Loading | Home loaded, then GPRS, page size 20 → 50 | Loading indicator | state-loading.png |
| Empty | /?page=999 | 200 [] → "No more quotes.", Next disabled | state-empty.png |
| 4xx as friendly message | /?page=0 | 400 problem+json, 1 request (not retried) → "page must be 1 or greater." | state-4xx-page0.png |
| 404 | /quotes/999999999 | 404, 1 request → "This quote no longer exists." | state-404.png |
| Client validation | empty create form | field errors, no POST sent | state-create-validation.png |
| API down | backend stopped | see bug below | bug-api-down-500.png, fix-api-down.png |

## Bug caught: API down showed "Something went wrong on our side"
- Agent's assumption: every 500 is a real server error → kind 'server', never retried.
- Wrong for our setup: with the API stopped, the Angular dev proxy answers 500, Content-Type text/plain, empty body. The user saw "Something went wrong on our side" while the server wasn't even running, and GETs were never retried.
- Fix: a 5xx without a ProblemDetails body = API unreachable → kind 'network', GET retried twice. The real API's 500 (application/problem+json) stays 'server', no retry.
- After fix: 3 requests (~0 / 300 / 900 ms), message "Can't reach the server… is the API running on http://localhost:5143?" (fix-api-down.png). Tests added for proxy 500, real 500, and POST not retried.

## What breaks if the API contract changes
- List returns {items, total} instead of an array → contract test (a) fails, Home can't render quotes.
- Errors stop being application/problem+json → real 500s look like "can't reach server" and get retried; field errors stop showing under form fields.
- Error message text or field key changes (errors.page) → friendly messages change and contract tests b/c/e fail.