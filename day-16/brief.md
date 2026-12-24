Context: Repo ~/thinkschool, branch day-16/routing-lazy-guards. Angular 21 app (standalone, zoneless, signals) in day-16/quotes-web, copied from day-15. It calls the real ASP.NET API in day-12/QuotesApi through proxy.conf.json (/api -> http://localhost:5143).

Real API (read day-12/QuotesApi/QuoteEndpoints.cs to confirm):
- List:   GET /api/quotes?page=N&size=N  -> 200 JSON array of { id:number, author, text, createdAt, ownerId }; 400 ValidationProblemDetails for bad page/size.
- Detail: GET /api/quotes/{id:int}       -> 200 one quote, 404 problem+json if missing or soft-deleted.
- The route param :id in /quotes/:id is the quote's "id" field from the list response.

Current state: app.routes.ts uses eager `component:` for every route; auth.guard.ts is a functional CanActivateFn that redirects to /login?returnUrl=...; quote-detail-page validates :id with /^[1-9]\d*$/ and uses withComponentInputBinding.

HARD SCOPE RULES
1. Change files only inside day-16/. Do not touch day-12, day-13, day-14, day-15, other day-N folders, .github/, .env or user-secrets. You may READ day-12 to confirm the contract.
2. Do NOT commit and do NOT push.

TASKS
1. Lazy-loaded routes: convert the page routes to loadComponent (dynamic import) so each page is its own chunk. Keep the home page eager or lazy, but explain your choice. Keep titles, data and the authGuard exactly as they behave now. Keep the '**' fallback.
2. Functional auth guard: keep authGuard functional. Make sure an unauthenticated user cannot even download the guarded page's chunk if that is possible with canMatch; if you add canMatch, keep the returnUrl redirect working. Explain canActivate vs canMatch in your output.
3. Route params: /quotes/:id must map to the API "id" field. Keep the client-side validation, and make sure an id the API can never accept (non-number, 0, negative, decimal, or larger than the backend's int route constraint can parse) shows a clear "not a valid quote id" message WITHOUT calling the API. Confirm the backend constraint in QuoteEndpoints.cs ({id:int}) and use its real limit.
4. View Transition between the quotes list and a quote detail: enable withViewTransitions() in provideRouter, and give the clicked card's quote text and the detail page's quote text the same view-transition-name (unique per quote id, set only on the clicked/visible element so names never clash). It must:
   - be disabled under prefers-reduced-motion,
   - degrade gracefully in browsers without the View Transitions API (no errors, normal navigation),
   - work with the browser back button (detail -> list).
   Add a way from the card/modal to open /quotes/{id} if one does not exist yet.
5. Keep all existing behaviour: interceptors, retry, AppError messages, pagination, modal, create forms, owner-only delete.
6. In day-16/quotes-web/.gitignore, make sure every node_modules folder is ignored, including contract/node_modules (vitest writes a cache there when test:contract runs). Change "/node_modules" to "node_modules/" or add "contract/node_modules/". Confirm with: git status --short --ignored day-16 | grep node_modules.

TESTS (npm test)
- Routes: each lazy route has loadComponent that resolves to the right component; guarded routes keep authGuard.
- Guard: logged out -> UrlTree to /login with returnUrl; logged in -> true. Same for canMatch if added.
- Detail param: valid id calls GET /api/quotes/{id}; "abc", "0", "-1", "1.5" and a too-large id show the invalid-id message and send NO request.
- View transition: the card and detail share the same view-transition-name for one id.
- All existing tests still pass.

CHECKS
- npm test -- --watch=false, npx ng build (show the lazy chunk names from the build output), npm run test:contract (API running).

FINAL REPORT (print, do not commit)
1. New app.routes.ts and the guard code.
2. Lazy chunk names from the build output, and which route loads which chunk.
3. canActivate vs canMatch: what you used and why.
4. The int limit you used for :id and the line in QuoteEndpoints.cs it comes from.
5. How the view transition is wired (files, names) and what happens in browsers without support.
6. Test counts before and after, build result, git status --short.