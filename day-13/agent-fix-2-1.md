# Agent output for the Task 2 fix rounds, verbatim

Claude Code's replies to my two follow-up prompts after reviewing `agent-output-2.md`.

## Round 1: replace the `as ProblemDetails` cast with a guard, log non-HTTP errors

I made both fixes. npm run build succeeds and npm test -- --watch=false passes all 34 tests (5 test files). Nothing outside day-13/quotes-web changed.

Decision for you: your two instructions for the malformed-errors case conflicted.

The conflict: you said a body that fails isProblemDetails is treated as "no ProblemDetails", so its title can't be read. You also said those cases should fall back to the title.
What I did: I kept the strict guard, so a body with a bad errors field is ignored completely. The message falls back to the HTTP status text instead: "The API returned 400: Bad Request." and the tests assert exactly that.
One side effect: a real 500 with a malformed errors field now loses its title, so it counts as "unreachable" under the earlier rule.
If you want the title instead: the guard would have to treat a malformed errors field as if it were missing rather than rejecting the whole body. That's a small change; tell me if you want it.
What changed:

isProblemDetails(value: unknown) checks that title and detail are strings when present, and that errors, when present, is an object whose values are all string arrays. A body that isn't an object (null, an array, a string) is rejected too. describeApiError now has no as cast on the body, and tsc passes on the spec files.
Non-HTTP errors in the detail view are now logged with console.error(err) before the generic message is returned.
The diff below covers this round only. Last round's changes are also still uncommitted (only marked with git add -N), so a plain git diff shows both rounds together.


--- a/src/app/quotes/api-error.ts
+++ b/src/app/quotes/api-error.ts
@@ -6,12 +6,44 @@
   errors?: Record<string, string[]>;
 }
 
+function isStringArray(value: unknown): value is string[] {
+  return Array.isArray(value) && value.every((item) => typeof item === 'string');
+}
+
+/**
+ * True only when the body really has the ProblemDetails shape we read:
+ * title/detail are strings when present, and errors, when present, is a plain
+ * object whose values are all string arrays. Anything else is not trusted.
+ */
+export function isProblemDetails(value: unknown): value is ProblemDetails {
+  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
+    return false;
+  }
+  if ('title' in value && typeof value.title !== 'string') {
+    return false;
+  }
+  if ('detail' in value && typeof value.detail !== 'string') {
+    return false;
+  }
+  if ('errors' in value) {
+    const errors: unknown = value.errors;
+    if (typeof errors !== 'object' || errors === null || Array.isArray(errors)) {
+      return false;
+    }
+    const messages: unknown[] = Object.values(errors);
+    if (!messages.every(isStringArray)) {
+      return false;
+    }
+  }
+  return true;
+}
+
 export const UNREACHABLE_MESSAGE = 'Could not reach the API. Is it running on http://localhost:5143?';
 
 /** Turns an HttpClient error into a one-line message for the page. */
 export function describeApiError(err: HttpErrorResponse): string {
-  const problem: ProblemDetails | null =
-    typeof err.error === 'object' && err.error !== null ? (err.error as ProblemDetails) : null;
+  const body: unknown = err.error;
+  const problem: ProblemDetails | null = isProblemDetails(body) ? body : null;
 
   // Status 0 = browser could not connect. 502/503/504, or any 5xx without a
   // ProblemDetails title, is the dev proxy reporting that the API is down.
--- a/src/app/quotes/quote-detail.component.ts
+++ b/src/app/quotes/quote-detail.component.ts
@@ -60,6 +60,7 @@
 
   private describe(err: unknown): string {
     if (!(err instanceof HttpErrorResponse)) {
+      console.error(err);
       return 'Something went wrong while loading this quote.';
     }
     return err.status === 404 ? NOT_FOUND_MESSAGE : describeApiError(err);
--- a/src/app/quotes/quote-detail.component.spec.ts
+++ b/src/app/quotes/quote-detail.component.spec.ts
@@ -106,7 +106,7 @@
       response.complete();
     }
 
-    fail(id: number, err: HttpErrorResponse): void {
+    fail(id: number, err: unknown): void {
       this.pending.get(id)?.error(err);
     }
   }
@@ -167,4 +167,16 @@
     expect(text(fixture)).toContain('Author B');
   });
 
+  it('logs a non-HTTP error with console.error and shows a generic message', async () => {
+    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
+    const boom = new TypeError('quote.text is undefined');
+
+    await select(fixture, 3);
+    service.fail(3, boom);
+    await fixture.whenStable();
+
+    expect(consoleError).toHaveBeenCalledWith(boom);
+    expect(fixture.componentInstance.error()).toBe('Something went wrong while loading this quote.');
+    consoleError.mockRestore();
+  });
 });
--- /dev/null
+++ b/src/app/quotes/api-error.spec.ts
@@ -0,0 +1,54 @@
+import { HttpErrorResponse } from '@angular/common/http';
+
+import { describeApiError, isProblemDetails } from './api-error';
+
+function badRequest(body: unknown): HttpErrorResponse {
+  return new HttpErrorResponse({ error: body, status: 400, statusText: 'Bad Request' });
+}
+
+const TITLE = 'One or more validation errors occurred.';
+
+describe('isProblemDetails', () => {
+  it('accepts a well-formed validation ProblemDetails', () => {
+    expect(
+      isProblemDetails({ title: TITLE, status: 400, errors: { size: ['size must be between 1 and 100.'] } }),
+    ).toBe(true);
+  });
+
+  it('accepts an object with none of the optional fields', () => {
+    expect(isProblemDetails({ status: 404 })).toBe(true);
+  });
+
+  it.each([
+    ['null', null],
+    ['an empty string', ''],
+    ['an array', [TITLE]],
+    ['a numeric title', { title: 42 }],
+    ['a non-string detail', { title: TITLE, detail: { text: 'x' } }],
+    ['errors as a string', { title: TITLE, errors: 'size is wrong' }],
+    ['errors as an array of objects', { title: TITLE, errors: [{ size: 'size is wrong' }] }],
+    ['errors with a non-array value', { title: TITLE, errors: { size: 'size is wrong' } }],
+    ['errors with a non-string message', { title: TITLE, errors: { size: [101] } }],
+  ])('rejects %s', (_label: string, body: unknown) => {
+    expect(isProblemDetails(body)).toBe(false);
+  });
+});
+
+describe('describeApiError with a malformed body', () => {
+  it('errors as a string: does not throw and falls back to the status text', () => {
+    const err = badRequest({ title: TITLE, status: 400, errors: 'size must be between 1 and 100.' });
+    expect(() => describeApiError(err)).not.toThrow();
+    expect(describeApiError(err)).toBe('The API returned 400: Bad Request.');
+  });
+
+  it('errors as an array of objects: does not throw and falls back to the status text', () => {
+    const err = badRequest({ title: TITLE, status: 400, errors: [{ size: 'too big' }] });
+    expect(() => describeApiError(err)).not.toThrow();
+    expect(describeApiError(err)).toBe('The API returned 400: Bad Request.');
+  });
+
+  it('a well-formed body still shows the first validation message', () => {
+    const err = badRequest({ title: TITLE, status: 400, errors: { size: ['size must be between 1 and 100.'] } });
+    expect(describeApiError(err)).toBe('The API returned 400: size must be between 1 and 100.');
+  });
+});
Do you want the guard changed so a malformed errors field is ignored but the title is kept? Then those two tests would expect "The API returned 400: One or more validation errors occurred."

## Round 2: check each ProblemDetails field on its own, keep the title

A field that fails its check is now ignored rather than rejecting the whole body, so a bad errors field no longer loses the title. npm run build succeeds and npm test -- --watch=false passes all 36 tests (5 test files). Only api-error.ts and api-error.spec.ts changed.

The guard is now a reader. A yes/no type guard can only accept or reject the whole body; it can't keep some fields and drop others. So I replaced isProblemDetails with readProblemDetails(value: unknown): ProblemDetails | null:

It returns null when the body isn't an object (null, an empty string, a number, an array).
Otherwise it builds a new object that copies only the fields that pass:
title and detail when they are strings;
errors when a new isValidationErrors guard confirms it's an object whose values are all string arrays.
There are still no as casts, and nothing else used isProblemDetails.
Tests:

The two malformed-errors tests now expect "The API returned 400: One or more validation errors occurred."
The new 500 test checks that a body with a title and errors: 'boom' gives "The API returned 500: An error occurred while processing your request." and not the unreachable message.
The old "rejects %s" cases are split in two: "returns null for %s" for bodies that aren't objects, and "drops only the bad field for %s", which checks exactly which fields survive.

--- a/src/app/quotes/api-error.ts
+++ b/src/app/quotes/api-error.ts
@@ -10,40 +10,43 @@
   return Array.isArray(value) && value.every((item) => typeof item === 'string');
 }
 
+function isValidationErrors(value: unknown): value is Record<string, string[]> {
+  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
+    return false;
+  }
+  const messages: unknown[] = Object.values(value);
+  return messages.every(isStringArray);
+}
+
 /**
- * True only when the body really has the ProblemDetails shape we read:
- * title/detail are strings when present, and errors, when present, is a plain
- * object whose values are all string arrays. Anything else is not trusted.
+ * Reads the ProblemDetails fields we use from an untrusted response body.
+ * Each field is checked on its own: title and detail are kept only when they
+ * are strings, errors only when it is an object whose values are all string
+ * arrays. A field that fails its check is dropped; the rest are still used.
+ * Returns null when the body is not a JSON object at all.
  */
-export function isProblemDetails(value: unknown): value is ProblemDetails {
+export function readProblemDetails(value: unknown): ProblemDetails | null {
   if (typeof value !== 'object' || value === null || Array.isArray(value)) {
-    return false;
+    return null;
   }
-  if ('title' in value && typeof value.title !== 'string') {
-    return false;
+  const problem: ProblemDetails = {};
+  if ('title' in value && typeof value.title === 'string') {
+    problem.title = value.title;
   }
-  if ('detail' in value && typeof value.detail !== 'string') {
-    return false;
+  if ('detail' in value && typeof value.detail === 'string') {
+    problem.detail = value.detail;
   }
-  if ('errors' in value) {
-    const errors: unknown = value.errors;
-    if (typeof errors !== 'object' || errors === null || Array.isArray(errors)) {
-      return false;
-    }
-    const messages: unknown[] = Object.values(errors);
-    if (!messages.every(isStringArray)) {
-      return false;
-    }
+  if ('errors' in value && isValidationErrors(value.errors)) {
+    problem.errors = value.errors;
   }
-  return true;
+  return problem;
 }
 
 export const UNREACHABLE_MESSAGE = 'Could not reach the API. Is it running on http://localhost:5143?';
 
 /** Turns an HttpClient error into a one-line message for the page. */
 export function describeApiError(err: HttpErrorResponse): string {
-  const body: unknown = err.error;
-  const problem: ProblemDetails | null = isProblemDetails(body) ? body : null;
+  const problem = readProblemDetails(err.error);
 
   // Status 0 = browser could not connect. 502/503/504, or any 5xx without a
   // ProblemDetails title, is the dev proxy reporting that the API is down.
--- a/src/app/quotes/api-error.spec.ts
+++ b/src/app/quotes/api-error.spec.ts
@@ -1,54 +1,69 @@
 import { HttpErrorResponse } from '@angular/common/http';
 
-import { describeApiError, isProblemDetails } from './api-error';
+import { UNREACHABLE_MESSAGE, describeApiError, readProblemDetails } from './api-error';
 
-function badRequest(body: unknown): HttpErrorResponse {
-  return new HttpErrorResponse({ error: body, status: 400, statusText: 'Bad Request' });
+function errorResponse(body: unknown, status = 400, statusText = 'Bad Request'): HttpErrorResponse {
+  return new HttpErrorResponse({ error: body, status, statusText });
 }
 
 const TITLE = 'One or more validation errors occurred.';
+const SIZE_ERROR = 'size must be between 1 and 100.';
 
-describe('isProblemDetails', () => {
-  it('accepts a well-formed validation ProblemDetails', () => {
+describe('readProblemDetails', () => {
+  it('reads a well-formed validation ProblemDetails', () => {
     expect(
-      isProblemDetails({ title: TITLE, status: 400, errors: { size: ['size must be between 1 and 100.'] } }),
-    ).toBe(true);
+      readProblemDetails({ title: TITLE, detail: 'd', status: 400, errors: { size: [SIZE_ERROR] } }),
+    ).toEqual({ title: TITLE, detail: 'd', errors: { size: [SIZE_ERROR] } });
   });
 
-  it('accepts an object with none of the optional fields', () => {
-    expect(isProblemDetails({ status: 404 })).toBe(true);
+  it('returns an empty object for an object with none of the fields', () => {
+    expect(readProblemDetails({ status: 404 })).toEqual({});
   });
 
   it.each([
     ['null', null],
     ['an empty string', ''],
+    ['a number', 500],
     ['an array', [TITLE]],
-    ['a numeric title', { title: 42 }],
-    ['a non-string detail', { title: TITLE, detail: { text: 'x' } }],
-    ['errors as a string', { title: TITLE, errors: 'size is wrong' }],
-    ['errors as an array of objects', { title: TITLE, errors: [{ size: 'size is wrong' }] }],
-    ['errors with a non-array value', { title: TITLE, errors: { size: 'size is wrong' } }],
-    ['errors with a non-string message', { title: TITLE, errors: { size: [101] } }],
-  ])('rejects %s', (_label: string, body: unknown) => {
-    expect(isProblemDetails(body)).toBe(false);
+  ])('returns null for %s', (_label: string, body: unknown) => {
+    expect(readProblemDetails(body)).toBeNull();
   });
+
+  it.each([
+    ['a numeric title', { title: 42, detail: 'd' }, { detail: 'd' }],
+    ['a non-string detail', { title: TITLE, detail: { text: 'x' } }, { title: TITLE }],
+    ['errors as a string', { title: TITLE, errors: 'size is wrong' }, { title: TITLE }],
+    ['errors as an array of objects', { title: TITLE, errors: [{ size: 'x' }] }, { title: TITLE }],
+    ['errors with a non-array value', { title: TITLE, errors: { size: 'x' } }, { title: TITLE }],
+    ['errors with a non-string message', { title: TITLE, errors: { size: [101] } }, { title: TITLE }],
+  ])('drops only the bad field for %s', (_label: string, body: unknown, expected: object) => {
+    expect(readProblemDetails(body)).toEqual(expected);
+  });
 });
 
 describe('describeApiError with a malformed body', () => {
-  it('errors as a string: does not throw and falls back to the status text', () => {
-    const err = badRequest({ title: TITLE, status: 400, errors: 'size must be between 1 and 100.' });
+  it('errors as a string: does not throw and falls back to the title', () => {
+    const err = errorResponse({ title: TITLE, status: 400, errors: SIZE_ERROR });
     expect(() => describeApiError(err)).not.toThrow();
-    expect(describeApiError(err)).toBe('The API returned 400: Bad Request.');
+    expect(describeApiError(err)).toBe('The API returned 400: One or more validation errors occurred.');
   });
 
-  it('errors as an array of objects: does not throw and falls back to the status text', () => {
-    const err = badRequest({ title: TITLE, status: 400, errors: [{ size: 'too big' }] });
+  it('errors as an array of objects: does not throw and falls back to the title', () => {
+    const err = errorResponse({ title: TITLE, status: 400, errors: [{ size: 'too big' }] });
     expect(() => describeApiError(err)).not.toThrow();
-    expect(describeApiError(err)).toBe('The API returned 400: Bad Request.');
+    expect(describeApiError(err)).toBe('The API returned 400: One or more validation errors occurred.');
   });
 
+  it('a 500 with a title and malformed errors shows the title, not unreachable', () => {
+    const title = 'An error occurred while processing your request.';
+    const err = errorResponse({ title, status: 500, errors: 'boom' }, 500, 'Internal Server Error');
+    const message = describeApiError(err);
+    expect(message).not.toBe(UNREACHABLE_MESSAGE);
+    expect(message).toBe('The API returned 500: An error occurred while processing your request.');
+  });
+
   it('a well-formed body still shows the first validation message', () => {
-    const err = badRequest({ title: TITLE, status: 400, errors: { size: ['size must be between 1 and 100.'] } });
+    const err = errorResponse({ title: TITLE, status: 400, errors: { size: [SIZE_ERROR] } });
     expect(describeApiError(err)).toBe('The API returned 400: size must be between 1 and 100.');
   });
 });
The diff is against the previous round's two files; all the detail-view work from earlier is still uncommitted too.