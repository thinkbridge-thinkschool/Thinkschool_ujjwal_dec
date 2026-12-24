Context: Repo ~/thinkschool, branch day-16/signal-store. Angular 21 app (standalone, zoneless, signals) in day-16/quotes-web. It calls the real ASP.NET API in day-12/QuotesApi via proxy.conf.json (/api -> http://localhost:5143).

Feature: the Home quotes list. Today its state lives inside pages/home-page.component.ts (page/size from the URL, search, reloads counter, deleting, errorMessage, filtered, hasNext, pastTheEnd, delete confirm + result), and QuoteService keeps a plain Map cache (cachedPage/cachedQuote, cleared after create/delete).

Real API it touches (confirm in day-12/QuotesApi/QuoteEndpoints.cs):
- GET /api/quotes?page=N&size=N -> 200 array of { id:number, author, text, createdAt, isDeleted, ownerId }; newest first (OrderByDescending Id); 400 ValidationProblemDetails for bad page/size. No total count.
- DELETE /api/quotes/{id:int} -> 204; 401 without token; 403 if not the owner; 404 if already gone (soft delete).
- GET /api/quotes/count -> { count } (live quotes only).

HARD SCOPE RULES
1. Change files only inside day-16/. Do not touch day-12 or any other day-N folder, .github/, .env or user-secrets. Do NOT commit or push.
2. Signals only: no NgRx, no @ngrx/signals, no new state library.
3. Keep all current behaviour: interceptors, retry, AppError messages, URL-driven pagination, search, modal, owner-only delete, view transition, lazy routes, guards.

TASK
1. Create quotes/quotes-list.store.ts: an @Injectable signal store for the Home list.
   - Private writable signals; expose ONLY readonly signals / computed (asReadonly()), never the writable ones.
   - State: page, size, items, status ('idle' | 'loading' | 'loaded' | 'error'), error (AppError | null), search, pendingDeleteIds (Set of ids being deleted), lastDeleteResult.
   - computed: filtered (search over author/text on the current page), isEmpty, hasNext (items.length === size), hasPrev, pastTheEnd.
   - Actions: load(page, size), reload(), setSearch(text), deleteQuote(id).
   - Concurrency rules you must handle and explain:
     a) A newer load always wins over an older one (no stale page overwriting a newer page).
     b) A delete that finishes while a page load is in flight must not be lost or overwritten by that older load.
     c) Two deletes at once: each id tracked separately; the same id cannot be deleted twice in parallel.
     d) Delete 404 (already gone) removes it from the list and reloads; 401/403 keep it and show the existing messages.
   - Decide where the cache lives (store vs QuoteService) and explain; there must be one source of truth.
2. Make home-page.component.ts a thin view over the store (inject the store, read signals, call actions). URL -> store sync stays in the page.
3. Write STATE-RULE.md in day-16/ as a DRAFT (I will rewrite it in my own words): when signals + a service are enough, and the concrete threshold to move to @ngrx/signals signal-store or NgRx (e.g. number of features sharing state, cross-feature effects, need for devtools/time-travel, team size). Make the thresholds specific to this app.

TESTS (npm test)
- Store unit tests with HttpTestingController: loading -> loaded; error -> AppError kept; empty page; hasNext/hasPrev; search filter; newer load wins (old response arrives last); delete during in-flight load keeps the delete; parallel deletes of two ids; same id twice sends one DELETE; delete 404 removes + reloads; 403 keeps the quote.
- Readonly check: the store exposes no writable signal (type-level or runtime test).
- All existing tests still pass (update only tests that reached into home-page internals; list which).

CHECKS
- npm test -- --watch=false, npx ng build, npm run test:contract (API running).

FINAL REPORT (print, do not commit)
1. The store's public API (signals + actions) and where state used to live.
2. How each concurrency rule (a-d) is handled, with the line/operator.
3. Where the cache lives now and why.
4. Files changed, test counts before/after, build result, git status --short.