# Day 14 Task 2: verification log (Signal Forms preview vs Reactive Forms)

**Order note:** Task 1 was already built with Signal Forms (`QuoteCreateComponent`). So in this task the agent built the
same form with Reactive Forms (`QuoteCreateReactiveComponent`), both forms sit on the same page, and I compared them
(`signal-vs-reactive.md`). The Signal Forms version is the subject of this verification; the Reactive one is the baseline.

Real Week-1 API: `POST /api/quotes`, body exactly `{ author, text }`, JWT with `quotes.write`. Server rules after
trimming: `text` 1-1000, `author` 1-200; 400 `errors.text` / `errors.author`; 201 returns
`{ id, author, text, createdAt, isDeleted, ownerId }` (`ownerId` and `createdAt` set by the server).
Both forms send only `{ author, text }`, trimmed (checked in the diff and in both specs).

## States I exercised in the browser

Each form shows a live line: `pristine · dirty · touched · valid · submitting`.

| State | What I did | Signal Forms | Reactive Forms | Screenshot |
|---|---|---|---|---|
| Pristine | Page load | `pristine: true · dirty: false · touched: false · valid: false` | same | sf-1-pristine.png, rf-1-pristine.png |
| Dirty + touched + validator firing + error display | Author "Ada", tabbed through Text without typing | `pristine: false · dirty: true · touched: true · valid: false`, "text must be 1-1000 characters." on Text | (baseline, same rules) | sf-2-dirty-touched-error.png |
| Touched but not dirty | Tabbed through Author without typing | `pristine: true · dirty: false · touched: true`, "author must be 1-200 characters." shown (errors show on blur) | | sf-3-touched-not-dirty.png |
| Failed submit | Author "ujjwal", Text empty, Add quote | Error on Text; Network shows no `POST /api/quotes` | | sf-4-failed-submit.png |
| Clean submit | Logged in, valid author + text, Add quote | `POST /api/quotes` 201, "Added quote 21015 by Ujjwal.", form reset, state back to `pristine: true · dirty: false · touched: false` | 201, "Added quote 21016 by Ujjwal.", same reset | sf-5-clean-submit.png, rf-5-clean-submit.png |
| Not logged in | Submitted while logged out | `POST /api/quotes` 401 (visible in the Network panel of the clean-submit screenshots), then login 200, then 201 | | sf-5-clean-submit.png |

A real 400 can't be produced from either form: the client validators use exactly the server's rules, so anything the
client sends is accepted. The 400 paths are proven by `HttpTestingController` responses in the specs.

Build passes; 110 unit tests pass (`npm test -- --watch=false`).

## What I caught the agent getting wrong, and made it fix

**An over-claim of parity.** The first `signal-vs-reactive.md` said "Both components behave the same way" and listed
"puts 400 errors on the right field". But only the Reactive spec tested that a server error clears when the user edits
the field; the Signal Forms version had no such test, and I can't produce a 400 in the browser. If Signal Forms kept the
server error after an edit, the form would stay invalid and the user could never resubmit, so the claim was unproven.

I made the agent:
- add the missing Signal Forms test: after a 400 on Text, editing Text clears the error (`aria-invalid` removed) and a
  second submit sends a new POST. It passed. The agent traced why in the @angular/forms 21.2 source: errors returned
  from `submit()` go into a per-field `submissionErrors` linkedSignal whose source is that field's value, so editing the
  field resets them. No component change was needed;
- add a test for the Signal Forms state line (it had none);
- replace "behave the same way" with a table that claims shared behaviour only where both specs prove it, and marks
  the gaps "no" (e.g. focus after a 400 on Author is tested only for Reactive).

**A half-true claim I checked myself.** The agent wrote "Signal Forms has no pristine". I grepped `node_modules`:
`pristine` appears only in `signals-compat.d.ts`, on a class with `setValue`, `patchValue`, `registerOnChange`,
`markAsPristine`, i.e. the compatibility bridge that imitates `AbstractControl`. So the native field state has
`dirty()` but no `pristine()`; the doc now says exactly that.

Checked and fine: the Reactive validators reuse the trimmed `authorError` / `textError` rules instead of
`Validators.required` / `maxLength` (which don't trim and would let whitespace through); ids use an `rf-` prefix so they
don't clash; no `any` (Angular's own `ValidationErrors` is `any`-typed, read as `unknown`).

## Signal Forms vs Reactive Forms (short; full version in signal-vs-reactive.md)

- **Simpler in Signal Forms:** one `submit()` does touch-all, validity check, `submitting` and the double-submit guard
  (about 15 hand-written lines in Reactive); `focusBoundControl()` needs no element references; server errors returned
  from `action` attach to the field and clear on edit by themselves; every flag is a signal, which fits this zoneless app.
- **Still rough in Signal Forms:** `@experimental` in Angular 21; no `pristine()` on the native field state;
  `submit()` returns the same `false` for a server error and for a skipped double submit; refocusing after a 400 is
  manual; server errors live in state outside the public `FieldState` type; few examples online.
- **Reactive Forms:** stable and well known, has `pristine`, but you write submit, `submitting` and focus by hand and
  error values are `any`.
- Size is not a reason to pick either: 142 vs 147 TS lines, 71 vs 76 template lines.

## What breaks if the Week-1 quote contract changes

- **`text` renamed to `body`:** both forms still send `text`; the server returns 400 `errors.body`, which maps to no
  field, so both show only the generic "The API returned 400: ..." message.
- **New required field (e.g. `source`):** every submit gets 400 `errors.source`; same generic message, no input for it.
- **Text max tightened to 500:** both clients still allow 501-1000; the server's 400 `errors.text` lands on the Text
  field (and clears on edit), but the counters say /1000 until `quote-validators.ts` changes.
