Context: Repo ~/thinkschool, branch day-15/http-interceptors. Angular 21 app (standalone, zoneless, signals) in day-15/quotes-web, copied from day-14. It calls the real ASP.NET API from day-12/QuotesApi via proxy.conf.json (/api -> http://localhost:5143). Existing code already has: auth.interceptor.ts (adds Bearer to /api/*), api-error.ts (readProblemDetails, describeApiError), QuoteService, Signal + Reactive create forms, Home grid with pagination, detail page, owner-only delete.

HARD SCOPE RULES
1. Change files only inside day-15/. Do not touch day-12 (backend), day-13, day-14, any other day-N folder, .github/, .env or user-secrets. You may READ day-12/QuotesApi to confirm the real contract.
2. Never print or commit secrets. The contract test must not contain any email/password.
3. Do NOT commit and do NOT push.

PART 1 - CHARACTERIZATION TEST FIRST (before any interceptor change)
Pin the REAL Week-1 API contract by calling the running API (http://localhost:5143) with Node fetch.
- Put it in day-15/quotes-web/contract/quotes-api.contract.spec.ts with its own vitest config (node environment), and add an npm script "test:contract". It must NOT run as part of npm test / ng test.
- Read day-12/QuotesApi (QuoteEndpoints.cs, AuthEndpoints.cs, Quote.cs) and pin exactly what is there today:
  a) GET /api/quotes?page=1&size=3 -> 200, JSON array, length <= 3, every item has id (number), author (string), text (string), createdAt (string), ownerId.
  b) GET /api/quotes?page=0 -> 400 ValidationProblemDetails: content-type application/problem+json, status 400, title present, errors.page is a non-empty string array.
  c) GET /api/quotes?size=101 -> 400 with errors.size.
  d) GET /api/quotes/999999999 -> 404.
  e) POST /api/auth/login with empty email/password -> 400 ValidationProblemDetails.
  f) POST /api/quotes without a token -> 401.
- Use only anonymous calls (no credentials needed).
- If the API is not running, fail with a clear message "Start the API first: dotnet run in day-12/QuotesApi".
- Run it and show it GREEN before starting Part 2.

PART 2 - FUNCTIONAL INTERCEPTORS against that contract
1. Auth header: keep the existing auth interceptor behaviour (Bearer only on /api/*, never on other URLs). Add tests if missing.
2. Retry with backoff (new, retry.interceptor.ts):
   - Retry ONLY idempotent methods (GET, HEAD). Never POST, PUT, PATCH, DELETE.
   - Retry only transient failures: status 0 (network), 502, 503, 504. Never retry 4xx or 500.
   - Max 2 retries, exponential backoff 300ms then 600ms (make the delays configurable for tests).
   - Must not break cancellation: when switchMap unsubscribes, pending retries stop.
3. Typed error mapping (new, error.interceptor.ts + app-error.ts):
   - Map HttpErrorResponse to a typed AppError: { kind: 'validation' | 'unauthorized' | 'forbidden' | 'not-found' | 'network' | 'server', status, message, fieldErrors?: Record<string, string[]>, problem? }.
   - Build it from the ProblemDetails / ValidationProblemDetails body (title, detail, errors). Keep fieldErrors so the create forms can still show server field errors under the right field.
   - message is a friendly sentence for the user (e.g. validation -> the first field message from the server; 404 -> "This quote no longer exists."; network -> "Can't reach the server. Check your connection and try again."; 5xx -> "Something went wrong on our side. Please try again.").
   - Keep existing behaviour: 401 still logs out and asks to log in; 403 on create still says "Your account is not allowed to add quotes."
   - Move components/forms to use AppError instead of reading HttpErrorResponse directly; remove dead code in api-error.ts only if nothing uses it.
4. Register in app.config.ts with provideHttpClient(withInterceptors([...])). In your output, explain the ORDER you chose and why (which interceptor is outermost, where retry sits relative to auth and error mapping).
5. Show a 4xx as a friendly message in the UI: opening Home with ?page=0 in the URL must show the server's page message (from ValidationProblemDetails) in the role="alert" error state, not a generic error. Detail page for a missing id must show the 404 message.

TESTS (in normal npm test, with HttpTestingController and fake timers)
- Retry: GET 503 then 200 -> succeeds after 1 retry; GET 503 x3 -> fails with AppError kind 'server' after exactly 2 retries; delays are 300 then 600; POST 503 is NOT retried; GET 400 and GET 404 are NOT retried; unsubscribe during backoff sends no more requests.
- Error mapping: ValidationProblemDetails -> kind 'validation' with fieldErrors; 401 -> 'unauthorized'; 403 -> 'forbidden'; 404 -> 'not-found'; status 0 -> 'network'; 500 -> 'server'; non-JSON error body still maps safely.
- Auth: Bearer on /api/*, not on other URLs, none when logged out.
- UI: Home with page=0 shows the server's page message; loading, empty and error states still render.
- All existing tests must still pass (update only those that read HttpErrorResponse directly, and say which).

CHECKS
- npm run test:contract (API running) -> green
- npm test -- --watch=false -> green
- npx ng build -> success

FINAL REPORT (print, do not commit)
1. Contract test file path and its passing output.
2. List of new/changed files with one line each.
3. Interceptor order and why.
4. Test counts before and after, build result.
5. Any assumption you made about the API contract, with the file/line in day-12 you based it on.
6. git status --short