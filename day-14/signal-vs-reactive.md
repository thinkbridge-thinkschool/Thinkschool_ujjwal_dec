# Signal Forms vs Reactive Forms: one create-quote form, built twice

Both components are in `quotes-web/src/app/quotes/` and appear on the same page:

| | Signal Forms | Reactive Forms |
|---|---|---|
| Component | `quote-create.component.ts` | `quote-create-reactive.component.ts` |
| Package | `@angular/forms/signals` (marked `@experimental 21.0.0` in the type definitions) | `@angular/forms`, stable |
| TS lines | 142 | 147 |
| Template lines | 71 | 76 |
| Spec lines | 340 | 353 (includes 12 validator boundary cases, run through the `FormControl`s) |

The line counts are almost the same, so neither version is shorter in a meaningful way. The difference is in which work the library does for you and which work you write yourself.

## What the tests prove, and for which version

Only the rows marked "yes" in both columns are claimed as shared behaviour. Every row comes from `quote-create.component.spec.ts` (Signal) or `quote-create-reactive.component.spec.ts` (Reactive), unless a note says otherwise.

| Behaviour | Signal spec | Reactive spec |
|---|---|---|
| Every `<label for>` matches an input id | yes | yes (and the ids differ from the Signal ids) |
| Text counter counts trimmed characters | yes | yes |
| After blur, an empty author gets `aria-invalid` plus `aria-describedby` pointing at a `role="alert"` error | yes | yes |
| Whitespace-only text is invalid and is described by its error and the counter | yes | yes |
| `aria-invalid` and `aria-describedby` clear once the value becomes valid | yes | yes |
| Submit with both fields invalid: focus goes to author, nothing is sent | yes | yes |
| Submit with only text invalid (1001 characters): focus goes to text, nothing is sent | yes | yes |
| A 201-character author is rejected before sending | no (only in `quote-validators.spec.ts`, for the shared function) | yes |
| Boundary values 200/201 and 1000/1001, plus whitespace | through the shared functions in `quote-validators.spec.ts` | through the form controls |
| The body sent is exactly `{ author, text }`, trimmed | yes | yes |
| While saving: button disabled and `aria-busy="true"` | yes | yes |
| A second submit while saving sends nothing | yes | yes |
| After a 201: form resets, `created` emits, `role="status"` shows the success line | yes | yes |
| 400 `errors.text` shown on Text, Text focused, no form-level alert | yes | yes |
| 400 `errors.author` shown on Author | yes | yes |
| 400 `errors.author` focuses Author | no | yes |
| A 400 server error clears when the field is edited | yes | yes |
| After clearing, a second submit sends a new POST | yes | no |
| 401: "Please log in to add a quote.", token dropped | yes | yes |
| 403: "Your account is not allowed to add quotes.", token kept | yes | yes |
| Proxy 500 with no body: the unreachable message | yes | yes |
| State line (pristine, dirty, touched, valid, submitting) follows the form, including `submitting: true` while saving and the reset after success | yes | yes |

**Not proven by any test, for either version:**
- The created quote appearing at the top of the list. Both forms emit `created` to the same `QuoteListComponent.onCreated`, and no spec covers that handler.

**Why a 400 can't be reproduced in the browser:** the client validators use exactly the server's rules (`quote-validators.ts`). So any form the client lets through is one the server accepts, and a real 400 can't be triggered from either form. The 400 paths are proven only by `HttpTestingController` responses in the specs.

## How each concern is done

| Concern | Signal Forms | Reactive Forms |
|---|---|---|
| Model | `signal<NewQuote>` plus `form(model, schema)`. The model is the source of truth. | A `FormGroup` of `FormControl<string>` with `nonNullable: true`. The controls are the source of truth. |
| Validation | `validate(p.author, ({value}) => ({kind, message}) \| undefined)`. Errors are typed objects with a `message`. | A `ValidatorFn` that returns `{ author: message }`. `ValidationErrors` is typed `{ [key: string]: any }`, so reading the message back needs an `unknown` plus `typeof` check (`firstError`). |
| Field state | `field().touched()`, `dirty()`, `valid()`, `invalid()`, `submitting()`. All are signals. | `control.touched`, `dirty`, `pristine`, `valid`, `invalid`. All are plain properties; there is also an `events` observable. |
| `pristine` | The native field state (`FieldState`) has `dirty()` but **no `pristine()`**, so the state line shows `!dirty()`. `pristine` exists only on the compatibility bridges that imitate the Reactive Forms API: `SignalFormControl`, which `extends AbstractControl` (`node_modules/@angular/forms/types/signals-compat.d.ts`), and the internal `InteropNgControl` shim (`_structure-chunk.d.ts`). | Built in. |
| `submitting` | Built in. `submit()` returns `false` straight away when the form is already submitting. | **Missing**: the component keeps its own `submitting` signal and a guard. |
| Submit flow | One `submit(form, { action, onInvalid })` call marks every field touched, skips `action` when the form is invalid (then runs `onInvalid`), and sets `submitting` around `action`. | Written by hand: `markAllAsTouched()`, `if (invalid)`, set `submitting`, then `try/finally`. |
| 400 server errors | `action` returns `[{ fieldTree: f.text, kind: 'server', message }]`. See the finding below. | `control.setErrors({ server: message })`. The validators run again on the next value change and replace it. |
| Focus first invalid | `field().focusBoundControl()`, with no element references. | `viewChild` references to both inputs, plus a hand-written mapping from control to element. |
| Reset after success | `f().reset({ ...EMPTY })` with the value passed in. | `reset()` returns each control to its `nonNullable` initial value. |
| Template binding | `[formField]="quoteForm.author"` | `[formGroup]` + `formControlName="author"` + `(ngSubmit)` |

## Finding: what Signal Forms does with errors returned from `submit()`

This was checked by the new Signal test and by reading `@angular/forms` 21.2.28 (`fesm2022/_validation_errors-chunk.mjs`, `submit` and `setSubmissionErrors`):

1. When `action` resolves with errors, `submit()` groups them by their `fieldTree` (an error without one goes to the submitted form). It then writes each group into that field's `submitState.submissionErrors`, and `submit()` returns `false`.
2. `submissionErrors` is a `linkedSignal` whose source is **that field's value**, and whose computation resets to `[]`. The field's `errors()` list is sync validators plus tree validators plus `submissionErrors`.
3. So when the user edits Text, the server error on Text disappears, and `invalid()` / `aria-invalid` follow automatically. No component code is involved.
   - The test proves this: after the edit, `aria-invalid` is gone, and a second submit sends a new POST with the edited text.
   - Editing *another* field should not clear Text's error, since the source is per field. This was read from the source but is **not tested**.

The component needed no fix.

## Where Signal Forms is simpler

- **Submit.** `submit()` replaces about 15 lines of hand-written code in the Reactive version: touching every field, checking validity, tracking `submitting`, the double-submit guard, and `try/finally`.
- **Server errors.** Returning `[{ fieldTree, kind, message }]` from `action` is part of the API, and clearing on edit is built in through the value-linked signal described above.
  - The Reactive version gets the same visible result from `setErrors`. But that is a side effect that *any* later validity run replaces, not only an edit by the user.
- **Focus.** `focusBoundControl()` means the component needs no element references.
- **Signals all the way through.** In this zoneless app every Signal Forms flag is a signal.
  - Reactive Forms flags are plain properties. The Reactive state line updates only because a DOM event or one of the component's own signals triggers change detection.
  - That holds in this component, and the tests confirm it, but it is an assumption to keep in mind.
- **Typed errors.** Signal Forms errors carry a typed `message`. In Reactive Forms the message format is a convention, and the values are typed `any`.

## Where Signal Forms is still rough, or missing things

- **It is experimental.** Every API used here is marked `@experimental 21.0.0`.
- **No `pristine()` on the native field state.** It exists only on the compatibility bridges that imitate `AbstractControl`.
- **It removes attributes you wrote yourself.** In the login form, the `FormField` directive took away a static `required` attribute because no `required()` rule was set. We added `aria-required="true"` instead.
- **Refocusing after server errors is your job.** `onInvalid` runs only when client validation fails. After a 400, the component checks that `submit()` returned `false` and calls `focusFirstInvalid()` again.
  - The same `false` also comes back when `submit()` is skipped because a submit is already in flight. The component can't tell the two cases apart by the return value.
- **Server errors are invisible from outside.** They live in a field's `submitState`, which isn't part of the public `FieldState` type. You see them only through `errors()`, mixed in with the client errors.
- **New concepts.** `FieldTree`, `TreeValidationResult`, `ValidationError.WithOptionalFieldTree`, and the `form()()` call-the-field pattern. There are far fewer examples and answers than for Reactive Forms.
- **Async tests are no easier.** Both specs need the same `settle()` helper, because the async submit finishes after `whenStable()`.

## Where Reactive Forms is still the better choice

- It is stable, documented and widely understood.
- `pristine` is built in.
- `reset()` uses the `nonNullable` initial values.
- The cost is more hand-written code for submit, focus and `submitting`, untyped error values, and no signals.

## Not compared here

These are not claimed either way, because neither component uses them:
- async validators
- arrays of fields
- disabled fields
- `updateOn: 'blur' | 'submit'`
- custom `ControlValueAccessor`s
- mixing the two styles
