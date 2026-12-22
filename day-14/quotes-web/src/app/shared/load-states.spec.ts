import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { HomePageComponent } from '../pages/home-page.component';
import { QuoteDetailPageComponent } from '../pages/quote-detail-page.component';
import { UNREACHABLE_MESSAGE } from '../quotes/api-error';
import { NOT_FOUND_MESSAGE } from '../quotes/quote-detail.component';
import { quote } from '../testing/test-quotes';

describe('loading, error and empty states on the data pages', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: '', component: HomePageComponent },
            { path: 'quotes/:id', component: QuoteDetailPageComponent },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  function root(): HTMLElement {
    const el = harness.routeNativeElement;
    if (!el) throw new Error('no routed component');
    return el;
  }

  describe('Home', () => {
    it('is aria-busy with a loading status while the page loads', async () => {
      await harness.navigateByUrl('/');
      const results = root().querySelector('.results');
      expect(results?.getAttribute('aria-busy')).toBe('true');
      expect(root().querySelector('[role="status"].loading')?.textContent?.trim()).toBe('Loading quotes…');

      http.expectOne((r) => r.url === '/api/quotes').flush([quote(1)]);
      await harness.fixture.whenStable();
      expect(results?.hasAttribute('aria-busy')).toBe(false);
      expect(root().querySelector('.loading')).toBeNull();
    });

    it('shows describeApiError in role="alert", and Try again loads the page again', async () => {
      await harness.navigateByUrl('/?page=2&size=10');
      http.expectOne((r) => r.url === '/api/quotes').flush('', { status: 500, statusText: 'Internal Server Error' });
      await harness.fixture.whenStable();

      expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe(UNREACHABLE_MESSAGE);
      expect(root().querySelector('.grid')).toBeNull();

      root().querySelector<HTMLButtonElement>('.error button')?.click();
      await harness.fixture.whenStable();
      http
        .expectOne((r) => r.url === '/api/quotes' && r.params.get('page') === '2' && r.params.get('size') === '10')
        .flush([quote(11)]);
      await harness.fixture.whenStable();
      expect(root().querySelector('[role="alert"]')).toBeNull();
      expect(root().querySelectorAll('app-quote-card').length).toBe(1);
    });

    it('shows an empty state when there are no quotes', async () => {
      await harness.navigateByUrl('/');
      http.expectOne((r) => r.url === '/api/quotes').flush([]);
      await harness.fixture.whenStable();
      expect(root().querySelector('.empty')?.textContent?.trim()).toBe('No quotes yet.');
    });
  });

  describe('Quote detail page', () => {
    it('is aria-busy while loading, then shows the quote', async () => {
      await harness.navigateByUrl('/quotes/5');
      const aside = root().querySelector('aside.detail');
      expect(aside?.getAttribute('aria-busy')).toBe('true');
      expect(root().querySelector('[role="status"].loading')?.textContent?.trim()).toBe('Loading quote 5…');

      http.expectOne('/api/quotes/5').flush(quote(5));
      await harness.fixture.whenStable();
      expect(aside?.hasAttribute('aria-busy')).toBe(false);
      expect(root().querySelector('blockquote')?.textContent).toContain('Quote text 5');
    });

    it('a 404 is shown in role="alert"', async () => {
      await harness.navigateByUrl('/quotes/9');
      http.expectOne('/api/quotes/9').flush(null, { status: 404, statusText: 'Not Found' });
      await harness.fixture.whenStable();
      expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe(NOT_FOUND_MESSAGE);
    });

    it('an id that is not a positive number is an error, with no request', async () => {
      await harness.navigateByUrl('/quotes/abc');
      expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe('"abc" is not a valid quote id.');
      http.expectNone((r) => r.url.startsWith('/api/quotes'));
    });
  });
});
