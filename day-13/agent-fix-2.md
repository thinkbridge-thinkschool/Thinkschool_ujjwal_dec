# Agent output for follow-up prompt 2, verbatim

Fixes: the error messages for API-down behind the dev proxy and for 400 validation errors. The words are unchanged; code fences were added so the diff renders as code.

---

I fixed both cases in describeError(). npm run build succeeds and npm test -- --watch=false passes all 10 tests (3 test files). I didn't touch anything outside that method except one new test file.

- **API down behind the proxy:** the page now says "Could not reach the API. Is it running on http://localhost:5143?" for status 0, 502, 503, 504, and any 5xx without a title in its body. A real API 500 with a ProblemDetails title still shows that title.
- **400 with validation errors:** the page shows the first message from errors, e.g. "The API returned 400: size must be between 1 and 100." Trailing full stops are stripped from the API's text before one is added, so the message never ends with two. If errors is missing, it falls back to detail, then title, then the status text.

describeError is still private. The new tests in quote-list.component.spec.ts trigger it through the component: they fail its first /api/quotes call and read the message it shows. Besides your four cases, I added two:

- a 504 whose body has a title, to confirm 502/503/504 count as unreachable no matter what the body contains, as you specified;
- a 400 without errors, to confirm the title fallback also ends with a single full stop.

day-13/ still isn't in git, so this diff compares against a copy of src I saved before editing:

```diff
--- src/app/quotes/quote-list.component.ts
+++ src/app/quotes/quote-list.component.ts
@@ -62,11 +62,27 @@
   }
 
   private describeError(err: HttpErrorResponse): string {
-    if (err.status === 0) {
+    const problem =
+      typeof err.error === 'object' && err.error !== null
+        ? (err.error as { title?: string; detail?: string; errors?: Record<string, string[]> })
+        : null;
+
+    // Status 0 = browser could not connect. 502/503/504, or any 5xx without a
+    // ProblemDetails title, is the dev proxy reporting that the API is down.
+    const unreachable =
+      err.status === 0 ||
+      err.status === 502 ||
+      err.status === 503 ||
+      err.status === 504 ||
+      (err.status >= 500 && !problem?.title);
+    if (unreachable) {
       return 'Could not reach the API. Is it running on http://localhost:5143?';
     }
-    const problem = err.error as { title?: string; detail?: string } | null;
-    const reason = problem?.detail ?? problem?.title ?? err.statusText;
+
+    const firstValidationError = Object.values(problem?.errors ?? {}).flat()[0];
+    const reason = (firstValidationError ?? problem?.detail ?? problem?.title ?? err.statusText ?? '')
+      .trim()
+      .replace(/\.+$/, '');
     return `The API returned ${err.status}${reason ? `: ${reason}` : ''}.`;
   }
 }
--- src/app/quotes/quote-list.component.spec.ts	1970-01-01 05:30:00
+++ src/app/quotes/quote-list.component.spec.ts
@@ -0,0 +1,71 @@
+import { provideHttpClient } from '@angular/common/http';
+import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
+import { TestBed } from '@angular/core/testing';
+
+import { QuoteListComponent } from './quote-list.component';
+
+const UNREACHABLE = 'Could not reach the API. Is it running on http://localhost:5143?';
+
+describe('QuoteListComponent describeError', () => {
+  let http: HttpTestingController;
+
+  beforeEach(() => {
+    TestBed.configureTestingModule({
+      imports: [QuoteListComponent],
+      providers: [provideHttpClient(), provideHttpClientTesting()],
+    });
+    http = TestBed.inject(HttpTestingController);
+  });
+
+  afterEach(() => http.verify());
+
+  /** Creates the component, fails its initial load with the given response, returns the message. */
+  function failWith(body: string | object, status: number, statusText: string): string {
+    const fixture = TestBed.createComponent(QuoteListComponent);
+    http.expectOne((r) => r.url === '/api/quotes').flush(body, { status, statusText });
+    const component = fixture.componentInstance;
+    expect(component.status()).toBe('error');
+    return component.errorMessage();
+  }
+
+  it('status 0 (no connection) is unreachable', () => {
+    const fixture = TestBed.createComponent(QuoteListComponent);
+    http
+      .expectOne((r) => r.url === '/api/quotes')
+      .error(new ProgressEvent('error'), { status: 0, statusText: '' });
+    expect(fixture.componentInstance.errorMessage()).toBe(UNREACHABLE);
+  });
+
+  it('dev proxy 500 with no body is unreachable', () => {
+    expect(failWith('', 500, 'Internal Server Error')).toBe(UNREACHABLE);
+  });
+
+  it('504 from the proxy is unreachable even with a body', () => {
+    expect(failWith({ title: 'Gateway Timeout' }, 504, 'Gateway Timeout')).toBe(UNREACHABLE);
+  });
+
+  it('real API 500 shows the ProblemDetails title', () => {
+    const body = { title: 'An error occurred while processing your request.', status: 500 };
+    expect(failWith(body, 500, 'Internal Server Error')).toBe(
+      'The API returned 500: An error occurred while processing your request.',
+    );
+  });
+
+  it('400 shows the first validation error with a single full stop', () => {
+    const body = {
+      title: 'One or more validation errors occurred.',
+      status: 400,
+      errors: { size: ['size must be between 1 and 100.'] },
+    };
+    expect(failWith(body, 400, 'Bad Request')).toBe(
+      'The API returned 400: size must be between 1 and 100.',
+    );
+  });
+
+  it('400 without errors falls back to the title with a single full stop', () => {
+    const body = { title: 'One or more validation errors occurred.', status: 400 };
+    expect(failWith(body, 400, 'Bad Request')).toBe(
+      'The API returned 400: One or more validation errors occurred.',
+    );
+  });
+});
```
