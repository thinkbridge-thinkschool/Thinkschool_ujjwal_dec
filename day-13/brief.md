# Brief to the agent (Claude Code)

The first prompt I gave Claude Code for Day 13 Task 1, verbatim.

```
Goal: in ~/thinkschool/day-13, scaffold an Angular 21 app named quotes-web that lists quotes
from my existing ASP.NET Core API. Do not change anything outside day-13.

My real API (Week 1, running locally on http://localhost:5143):
- GET /api/quotes?page={page}&size={size}  (anonymous; size must be 1-100, otherwise 400 ProblemDetails)
- Response: a JSON array, each item exactly:
  { "id": number, "author": string, "text": string, "createdAt": ISO string, "isDeleted": boolean, "ownerId": string }
- Soft-deleted quotes are already filtered out by the API.

Requirements:
1. Scaffold with: npx @angular/cli@21 new quotes-web --directory day-13/quotes-web --skip-git --style=css --ssr=false
   Standalone only: no NgModule anywhere.
2. Zoneless: provideZonelessChangeDetection() in app.config.ts, no zone.js in angular.json polyfills or package.json.
3. Dev proxy: proxy.conf.json forwarding /api to http://localhost:5143, wired in angular.json, so the app calls
   relative URLs (/api/quotes) and the API needs no CORS change.
4. QuoteService: get HttpClient with inject(), not constructor injection. One method getQuotes(page, size)
   returning Observable<Quote[]>. A Quote interface with exactly the fields above, same names.
5. QuoteListComponent (standalone):
   - state in signals: quotes = signal<Quote[]>([]), search = signal(''), status = signal<'loading'|'loaded'|'error'>('loading')
   - filtered = computed() from quotes AND search (case-insensitive match on author or text)
   - count = computed(() => filtered().length)
   - effect() that logs the search term and count to the console when they change
   - template uses @switch on status (loading / error with message / loaded),
     @if for "no quotes match" when filtered is empty, and @for (q of filtered(); track q.id) for the list
   - a search input bound to the search signal, showing author, text and createdAt (date pipe)
   - no *ngIf, *ngFor or ngModel
6. Load page 1, size 50 on start.

When done, show me every file you created or changed, and how to run it.
```

## Follow-up prompt 1 (after reviewing the first output)

```
Three fixes in day-13/quotes-web, nothing else:
1. Remove the unused router: delete provideRouter(routes) from app.config.ts and delete app.routes.ts.
2. In quote-list.component.html, inside the 'loaded' case, use three separate states:
   @if (quotes().length === 0) -> "No quotes yet."
   @else if (filtered().length === 0) -> No quotes match "{{ search() }}".
   @else -> the <ul> with the @for list.
3. My real API returns createdAt WITHOUT a timezone, e.g. "2026-12-10T11:01:40.163872", but the value is UTC.
   The browser parses that as local time, so the page shows the wrong time (5.5 h off in IST).
   In QuoteService.getQuotes, map each quote so createdAt ends with "Z" if it has no timezone already.
   Add a unit test for that mapping.
Then run npm run build and npm test -- --watch=false and show me the diff.
```

## Follow-up prompt 2 (after exercising the error states)

```
Two fixes in describeError() in day-13/quotes-web/src/app/quotes/quote-list.component.ts, nothing else:
1. API down behind the dev proxy: when my API is stopped, the Angular dev proxy answers 500 with no
   ProblemDetails body, so the page says "The API returned 500: Internal Server Error." That is wrong:
   the API returned nothing. Treat status 0, 502, 503, 504, and any 5xx whose body has no "title",
   as unreachable and show "Could not reach the API. Is it running on http://localhost:5143?".
   A real API 500 has a ProblemDetails body with a title, so it should still show that title.
2. 400 from my API: GET /api/quotes?size=101 returns ProblemDetails with
   title "One or more validation errors occurred." and errors { "size": ["size must be between 1 and 100."] }.
   Show the first message from errors when present (e.g. "The API returned 400: size must be between 1 and 100."),
   and never end the message with two full stops.
Add unit tests for describeError covering: status 0, proxy 500 without body, real 500 with title, 400 with errors.
Then run npm run build and npm test -- --watch=false and show me the diff.
```
