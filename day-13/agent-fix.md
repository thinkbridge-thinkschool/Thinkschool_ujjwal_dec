# Agent output for follow-up prompt 1, verbatim

Fixes: unused router, three loaded states, createdAt without a timezone. The words are unchanged; code fences were added so the diff renders as code.

---

I made all three fixes in day-13/quotes-web. npm run build succeeds and npm test -- --watch=false passes all 4 tests (2 test files).

- **Router removed:** provideRouter(routes) is gone from app.config.ts and app.routes.ts is deleted. Nothing in src refers to the router any more.
- **Three loaded states:** "No quotes yet.", then "No quotes match…", then the list. The "{{ count() }} of {{ quotes().length }} quotes" line still shows above all three.
- **UTC fix:** getQuotes now adds a Z to any createdAt that has no timezone. Values that already end in Z, +05:30 or -0800 are left alone. The new test quote.service.spec.ts checks all four cases. It also checks that your example 2026-12-10T11:01:40.163872 is read as 11:01:40 UTC, which is 16:31 in IST. A second new test checks that page and size are sent in the query string.

Because day-13/ isn't in git yet, git diff can't show these changes. I saved a copy of src before editing and compared against it. The 1970-01-01 dates are how diff marks a file that was added or deleted.

```diff
diff -ruN src/app/app.config.ts src/app/app.config.ts
@@ -4,15 +4,11 @@
   provideZonelessChangeDetection,
 } from '@angular/core';
 import { provideHttpClient, withFetch } from '@angular/common/http';
-import { provideRouter } from '@angular/router';
 
-import { routes } from './app.routes';
-
 export const appConfig: ApplicationConfig = {
   providers: [
     provideBrowserGlobalErrorListeners(),
     provideZonelessChangeDetection(),
     provideHttpClient(withFetch()),
-    provideRouter(routes),
   ],
 };
diff -ruN src/app/app.routes.ts src/app/app.routes.ts
--- src/app/app.routes.ts	2026-12-21 10:24:34
+++ src/app/app.routes.ts	1970-01-01 05:30:00
@@ -1,3 +0,0 @@
-import { Routes } from '@angular/router';
-
-export const routes: Routes = [];
diff -ruN src/app/quotes/quote-list.component.html src/app/quotes/quote-list.component.html
@@ -21,21 +21,23 @@
     @case ('loaded') {
       <p class="count">{{ count() }} of {{ quotes().length }} quotes</p>
 
-      @if (filtered().length === 0) {
+      @if (quotes().length === 0) {
+        <p class="state">No quotes yet.</p>
+      } @else if (filtered().length === 0) {
         <p class="state">No quotes match "{{ search() }}".</p>
+      } @else {
+        <ul>
+          @for (q of filtered(); track q.id) {
+            <li>
+              <blockquote>{{ q.text }}</blockquote>
+              <p class="meta">
+                <span class="author">{{ q.author }}</span>
+                <time [attr.datetime]="q.createdAt">{{ q.createdAt | date: 'medium' }}</time>
+              </p>
+            </li>
+          }
+        </ul>
       }
-
-      <ul>
-        @for (q of filtered(); track q.id) {
-          <li>
-            <blockquote>{{ q.text }}</blockquote>
-            <p class="meta">
-              <span class="author">{{ q.author }}</span>
-              <time [attr.datetime]="q.createdAt">{{ q.createdAt | date: 'medium' }}</time>
-            </p>
-          </li>
-        }
-      </ul>
     }
   }
 </section>
diff -ruN src/app/quotes/quote.service.ts src/app/quotes/quote.service.ts
@@ -1,15 +1,28 @@
 import { HttpClient, HttpParams } from '@angular/common/http';
 import { Injectable, inject } from '@angular/core';
-import { Observable } from 'rxjs';
+import { Observable, map } from 'rxjs';
 
 import { Quote } from './quote';
 
+/** Matches a trailing UTC designator or numeric offset: Z, +05:30, -0800. */
+const HAS_TIMEZONE = /(Z|[+-]\d{2}:?\d{2})$/i;
+
+/**
+ * The API stores createdAt in UTC but serialises it without a timezone,
+ * which browsers would otherwise read as local time.
+ */
+export function asUtc(timestamp: string): string {
+  return HAS_TIMEZONE.test(timestamp) ? timestamp : `${timestamp}Z`;
+}
+
 @Injectable({ providedIn: 'root' })
 export class QuoteService {
   private readonly http = inject(HttpClient);
 
   getQuotes(page: number, size: number): Observable<Quote[]> {
     const params = new HttpParams().set('page', page).set('size', size);
-    return this.http.get<Quote[]>('/api/quotes', { params });
+    return this.http
+      .get<Quote[]>('/api/quotes', { params })
+      .pipe(map((quotes) => quotes.map((q) => ({ ...q, createdAt: asUtc(q.createdAt) }))));
   }
 }
diff -ruN src/app/quotes/quote.service.spec.ts src/app/quotes/quote.service.spec.ts
--- src/app/quotes/quote.service.spec.ts	1970-01-01 05:30:00
+++ src/app/quotes/quote.service.spec.ts	2026-12-21 10:24:48
@@ -0,0 +1,58 @@
+import { provideHttpClient } from '@angular/common/http';
+import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
+import { TestBed } from '@angular/core/testing';
+import { firstValueFrom } from 'rxjs';
+
+import { Quote } from './quote';
+import { QuoteService } from './quote.service';
+
+function quote(id: number, createdAt: string): Quote {
+  return { id, author: 'A', text: 'T', createdAt, isDeleted: false, ownerId: 'o' };
+}
+
+describe('QuoteService', () => {
+  let service: QuoteService;
+  let http: HttpTestingController;
+
+  beforeEach(() => {
+    TestBed.configureTestingModule({
+      providers: [provideHttpClient(), provideHttpClientTesting()],
+    });
+    service = TestBed.inject(QuoteService);
+    http = TestBed.inject(HttpTestingController);
+  });
+
+  afterEach(() => http.verify());
+
+  it('requests the page and size as query parameters', async () => {
+    const result = firstValueFrom(service.getQuotes(2, 25));
+
+    const req = http.expectOne((r) => r.url === '/api/quotes');
+    expect(req.request.method).toBe('GET');
+    expect(req.request.params.get('page')).toBe('2');
+    expect(req.request.params.get('size')).toBe('25');
+    req.flush([]);
+
+    expect(await result).toEqual([]);
+  });
+
+  it('marks createdAt without a timezone as UTC and leaves zoned values alone', async () => {
+    const result = firstValueFrom(service.getQuotes(1, 50));
+
+    http.expectOne((r) => r.url === '/api/quotes').flush([
+      quote(1, '2026-12-10T11:01:40.163872'),
+      quote(2, '2026-12-10T11:01:40Z'),
+      quote(3, '2026-12-10T16:31:40+05:30'),
+      quote(4, '2026-12-10T03:01:40-0800'),
+    ]);
+
+    const quotes = await result;
+    expect(quotes.map((q) => q.createdAt)).toEqual([
+      '2026-12-10T11:01:40.163872Z',
+      '2026-12-10T11:01:40Z',
+      '2026-12-10T16:31:40+05:30',
+      '2026-12-10T03:01:40-0800',
+    ]);
+    expect(new Date(quotes[0].createdAt).toISOString()).toBe('2026-12-10T11:01:40.163Z');
+  });
+});
```

@angular/router is still listed in package.json because you asked for nothing else to change. Nothing imports it now, so it doesn't end up in the bundle, but you can remove it whenever you like.
