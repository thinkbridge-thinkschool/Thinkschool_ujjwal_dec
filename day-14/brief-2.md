Goal: in day-14/quotes-web, build the SAME create-a-quote form a second time with Angular Reactive Forms, next to the
existing Signal Forms version (QuoteCreateComponent), so I can compare the two. Do not change anything outside
day-14/quotes-web, and do not change the Signal Forms component's behaviour.

My real API (unchanged, see brief.md): POST /api/quotes, body exactly { "author": string, "text": string },
JWT with scope quotes.write required (401 / 403). Server rules, checked AFTER trimming: text 1-1000, author 1-200,
whitespace-only counts as empty; 400 ProblemDetails with errors.text / errors.author, one at a time, text first.
201 returns { id, author, text, createdAt, isDeleted, ownerId }; never send ownerId or createdAt.

Requirements:
1. New standalone QuoteCreateReactiveComponent using ReactiveFormsModule (typed FormGroup with
   FormControl<string> author and text, nonNullable), inject() for services, no `any`.
   Validators must enforce exactly the server rules above, including trimming; reuse quote-validators.ts where you can.
2. Same behaviour as the Signal Forms version: errors shown after blur or submit; on submit with errors focus the first
   invalid field and send nothing; submitting disables the button + aria-busy, no double submit; success resets the
   form and adds the quote to the top of the list; 400 errors.author / errors.text shown on the matching field and
   focused; 401 -> "Please log in to add a quote." + logout; 403 -> "Your account is not allowed to add quotes.";
   API down -> the existing unreachable message.
3. Same accessibility: <label for> + id (use different ids from the Signal Forms form), aria-invalid and
   aria-describedby pointing at the visible error, role="alert" errors, role="status" success, text counter.
4. Put both forms on the page, clearly titled "Add a quote (Signal Forms)" and "Add a quote (Reactive Forms)".
   Under each form show a small read-only line with its live state: pristine / dirty / touched / valid / submitting,
   so I can watch the flags change in the browser.
5. Tests for the reactive version matching the Signal Forms tests (validators incl. whitespace and 1000/1001,
   200/201, focus first invalid, aria wiring, 400 mapping, 401, 403, double submit).
6. Write day-14/signal-vs-reactive.md: a short, honest comparison grounded in these two components (line counts,
   how validation, touched/dirty, submit, server errors and focus are done in each): where Signal Forms is simpler,
   where it is still rough or missing compared to Reactive Forms. Do not claim parity where there isn't any.

Then run npm run build and npm test -- --watch=false, and show me every file you created or changed with its full diff.