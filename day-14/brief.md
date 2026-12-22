Goal: add a "create a quote" form to day-13/quotes-web (Angular 21, standalone, zoneless) that posts to my
real Week-1 API. Do not change anything outside day-13/quotes-web.

My real API (http://localhost:5143, proxied as /api):
- POST /api/quotes, body exactly { "author": string, "text": string }. Requires a JWT with scope quotes.write,
  otherwise 401 (no/invalid token) or 403 (token without the scope).
  Server rules, checked AFTER trimming: text 1-1000 characters, author 1-200 characters. The server checks text
  first and returns only one error at a time, as 400 ProblemDetails:
  { "title": "One or more validation errors occurred.", "errors": { "text": ["text must be 1-1000 characters."] } }
  (or errors.author). Success: 201 with the created Quote { id, author, text, createdAt, isDeleted, ownerId }.
  ownerId and createdAt are set by the server; the form must not send them.
- POST /api/auth/login, body { "email": string, "password": string } -> 200 { access_token, refresh_token, expires_in },
  401 for wrong email or password.

Requirements:
1. Form: use Angular Signal Forms (@angular/forms/signals) if this Angular version has them, otherwise Reactive Forms.
   Fields author and text only, typed model, no `any`. Validators must match the server exactly, including trimming:
   whitespace-only counts as empty.
2. Auth: a small login form (email, password) and an AuthService that keeps the access token in a signal in memory only
   (no localStorage/sessionStorage), plus a functional HTTP interceptor that adds Authorization: Bearer <token> to /api
   requests when a token exists. Never log the token or the password.
3. States: empty (pristine, no errors shown yet), invalid (errors shown after blur or submit), submitting (button
   disabled, aria-busy, no double submit), success (form reset, new quote shown at the top of the list), server error
   (400 -> show the message on the matching field from errors.author / errors.text; 401/403 -> "Please log in";
   API down -> the existing unreachable message).
4. Accessibility: every input has a <label for> with a matching id; on error the input gets aria-invalid="true" and
   aria-describedby pointing at the id of its visible error message; errors are announced (role="alert" or a live region);
   the whole flow works with the keyboard only; on submit with errors, focus moves to the first invalid field.
   Show a character counter for text (e.g. 12/1000).
5. Templates: @if / @for / @switch only.
6. Unit tests: validators (empty, whitespace-only, 1000 vs 1001 text, 200 vs 201 author), focus moves to the first
   invalid field on submit, aria-invalid + aria-describedby wiring, 400 errors.text mapped onto the text field,
   401 shows "Please log in", interceptor adds the header only when a token exists.

Then run npm run build and npm test -- --watch=false, and show me every file you created or changed with its full diff.