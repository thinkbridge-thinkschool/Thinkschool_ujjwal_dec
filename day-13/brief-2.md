Goal: extend day-13/quotes-web (Angular 21, standalone, zoneless) into a quotes list + detail view
against my real Week-1 API. Do not change anything outside day-13/quotes-web.

My real API (http://localhost:5143, already proxied as /api):
- GET /api/quotes?page={page}&size={size} -> JSON array of Quote (already used by QuoteListComponent)
- GET /api/quotes/{id} -> one Quote, anonymous. Returns 404 (ProblemDetails or empty body) when the quote
  does not exist or was soft-deleted.
- Quote fields, exactly: id: number, author: string, text: string, createdAt: string (UTC, sent WITHOUT a
  timezone, keep using asUtc()), isDeleted: boolean, ownerId: string

Requirements:
1. QuoteService: add getQuote(id: number): Observable<Quote> for GET /api/quotes/{id}, with the same asUtc
   mapping. Keep inject(HttpClient); no constructor injection.
2. List: clicking a quote selects it (selectedId = signal<number | null>(null)); highlight the selected item.
3. New standalone QuoteDetailComponent that receives the selected id as a signal input (input()) and keeps
   its own state in signals: loading, error message, and the loaded Quote. Show id, author, text,
   createdAt (date pipe) and ownerId. States: "Select a quote" when nothing is selected, loading, error,
   and a clear message for 404 ("This quote no longer exists").
4. Stale responses: if I select quote A and then quote B before A's response arrives, only B may ever
   be shown, whatever order the responses come back in.
5. Typed everywhere: no `any` (explicit or implicit), no `as any`.
6. Template: @if / @for (track) / @switch only; no *ngIf, *ngFor, ngModel.
7. Unit tests: detail shows the quote; 404 message; and the race: select A, select B, answer B, then
   answer A late -> B is still shown.

Then run npm run build and npm test -- --watch=false, and show me every file you created or changed.