# Day 14 Task 1: verification log (create-a-quote form + a11y)

App: `day-14/quotes-web` (copy of day-13/quotes-web, Angular 21, standalone, zoneless, Signal Forms), extended by Claude Code from `brief.md`.

Real Week-1 API (http://localhost:5143, proxied as /api):
- `POST /api/quotes`, body exactly `{ author, text }`; needs a JWT with scope `quotes.write` (policy `can-edit-quotes`).
  Rules from `Quote.Create`, checked after trimming: `text` 1-1000, `author` 1-200; one error at a time, text first:
  400 `errors.text = ["text must be 1-1000 characters."]` / `errors.author = ["author must be 1-200 characters."]`.
  201 returns `{ id, author, text, createdAt, isDeleted, ownerId }`; `ownerId` and `createdAt` are set by the server.
- `POST /api/auth/login`, body `{ email, password }`; 400 when either is blank (`string.IsNullOrWhiteSpace`), 401 when wrong.

## States I exercised in the browser

| State | What I did | What I saw | Screenshot |
|---|---|---|---|
| Empty | Logged in, left Author empty, text "hey", clicked Add quote | "author must be 1-200 characters." on Author, red border, focus moved to Author, no POST | state-empty-submit.png |
| Invalid | Pasted 1001 characters into Text (`copy('a'.repeat(1001))`) | Counter "1001/1000" in red, "text must be 1-1000 characters." (the server's exact message) | state-invalid-text.png |
| Success | Logged in as the seed user, added "Hey all!" | "Added quote 21013 by Ujjwal.", form reset to 0/1000, new quote at the top of the list (50 -> 51) | verify-success.png |
| Server error 401 | Logged out, submitted a valid quote | `POST /api/quotes` 401, "Please log in to add a quote." | state-401.png |
| Server error (API down) | Stopped the API, submitted a valid quote | "Could not reach the API. Is it running on http://localhost:5143?" | state-api-down.png |
| Submitting / 400 / 403 | Not reproducible by hand: the request is too fast to catch, the client blocks every 400 before sending, and my seed user has the scope | Covered by unit tests: button disabled + aria-busy + no double submit; 400 errors.text/errors.author mapped onto the field and focused; 403 message | (tests) |

## Accessibility checks

- **Keyboard only** (no mouse): Tab order Log out -> Author -> Text -> Add quote -> Search -> list items; the focus
  ring is visible on every stop; I added a quote ("hey all how are you all") and opened a quote's detail with Enter only.
- **axe DevTools** (axe-core 4.10.3, WCAG 2.1 AA), scanned while the Author error was showing: **0 issues**
  (critical 0, serious 0, moderate 0, minor 0). Screenshot: axe-scan.png.
- **Code review of the wiring**: every input has `<label for>` matching its `id`; on error the input gets
  `aria-invalid="true"` and `aria-describedby` pointing at the id of its visible error, and both use the same
  `showError()` condition, so the reference never points at a missing element; errors use `role="alert"`; the
  success message is a `role="status"` live region; Text is also described by its counter.

## The bug I caught the agent making, and made it fix

**Login validator did not match my API.** The login form used Signal Forms `required()`, which only rejects an empty
string. My `POST /api/auth/login` rejects whitespace-only values (`string.IsNullOrWhiteSpace`). In the browser, a real
email plus a password of three spaces passed the client: `POST login` went out, the API answered **400**, and the page
showed only the generic "The API returned 400: email and password are required." with no error on the password field
and no focus (bug-login-whitespace.png).
Email looked fine only by accident: the browser strips whitespace from `type="email"` inputs, so "   " became "".

Fix (agent-fix.md): `login-validators.ts` checks emptiness after trimming, like `quote-validators.ts`; only the check
trims, the password is sent exactly as typed. Now three spaces show "Enter your password." on the field, focus moves
there, and no request is sent (fix-login-whitespace.png). The agent also showed the two new tests fail on the old
`required()` version, and flagged a side effect of removing `required()` (the `required` attribute went away), which
it covered with `aria-required="true"` so screen readers still announce both fields as required.

**Also fixed (my brief's mistake):** I had asked for "401/403 -> Please log in". 403 means the user is logged in but
the token lacks `quotes.write`, so it now says "Your account is not allowed to add quotes." and keeps the token;
only 401 says "Please log in" and logs out.

Build passes; 80 unit tests pass (`npm test -- --watch=false`).

## Known limitations

- The access token lives in memory only, so a page reload logs you out, and after 15 minutes the next POST gets 401
  ("Please log in"): the refresh token is returned by the API but not used.
- "Log out" only forgets the token in the browser; it does not call `POST /api/auth/logout`.

## What breaks if the quote contract changes

- **Field renamed** (`text` -> `body`): the form still posts `{ author, text }`, the server sees an empty body field
  and returns 400 `errors.body`, which the form doesn't map to any field, so the user gets the generic
  "The API returned 400: ..." message.
- **New required field** (e.g. `source`): every submit gets 400 with `errors.source`; same generic message, and the
  form has no input for it.
- **Tightened length** (e.g. text max 500): the client still allows 501-1000 characters, the server returns 400
  `errors.text`, and the form shows the server's message on the Text field (mapped by key), but the counter still says
  /1000 and `quote-validators.ts` must be updated by hand.
