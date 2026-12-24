import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { NETWORK_MESSAGE, NOT_FOUND_MESSAGE, SERVER_MESSAGE } from '../http/app-error';
import { appInterceptors } from '../http/interceptors';
import { RETRY_CONFIG } from '../http/retry.interceptor';
import { quote } from '../testing/test-quotes';
import { HomePageComponent } from './home-page.component';
import { QuoteDetailPageComponent } from './quote-detail-page.component';

/** The pages with the real interceptor chain, answering with the API's real error bodies. */
describe('API errors in the UI (real interceptor chain)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        // Real retry logic, 1 ms / 2 ms waits so the test runs on real timers.
        { provide: RETRY_CONFIG, useValue: { maxRetries: 2, baseDelayMs: 1 } },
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

  const isQuotesGet = (r: { url: string; method: string }) =>
    r.url === '/api/quotes' && r.method === 'GET';
  const waitForRetry = () => new Promise((resolve) => setTimeout(resolve, 20));
  const PROXY_DOWN = {
    status: 500,
    statusText: 'Internal Server Error',
    headers: { 'Content-Type': 'text/plain' },
  };
  const REAL_500 = {
    status: 500,
    statusText: 'Internal Server Error',
    headers: { 'Content-Type': 'application/problem+json' },
  };

  function clickTryAgain(): void {
    const button = root().querySelector<HTMLButtonElement>('.error button');
    if (!button) throw new Error('Try again button missing');
    button.click();
  }

  function alertText(): string | undefined {
    return root().querySelector('[role="alert"]')?.textContent?.trim();
  }

  it("Home with ?page=0 shows the server's page message from ValidationProblemDetails", async () => {
    await harness.navigateByUrl('/?page=0');
    const req = http.expectOne((r) => r.url === '/api/quotes');
    expect(req.request.params.get('page')).toBe('0');
    req.flush(
      {
        type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: { page: ['page must be 1 or greater.'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await harness.fixture.whenStable();

    expect(alertText()).toBe('page must be 1 or greater.');
    expect(root().querySelector('.grid')).toBeNull();
  });

  it('Home still shows loading, then the grid', async () => {
    await harness.navigateByUrl('/');
    expect(root().querySelector('[role="status"].loading')).not.toBeNull();
    http.expectOne((r) => r.url === '/api/quotes').flush([quote(1)]);
    await harness.fixture.whenStable();
    expect(root().querySelector('.loading')).toBeNull();
    expect(root().querySelectorAll('.grid > li').length).toBe(1);
  });

  it('Home still shows the empty state', async () => {
    await harness.navigateByUrl('/');
    http.expectOne((r) => r.url === '/api/quotes').flush([]);
    await harness.fixture.whenStable();
    expect(root().querySelector('.state.empty')?.textContent?.trim()).toBe('No quotes yet.');
  });

  it('the detail page for a missing id shows the 404 message', async () => {
    await harness.navigateByUrl('/quotes/999999999');
    http.expectOne('/api/quotes/999999999').flush(
      {
        type: 'https://tools.ietf.org/html/rfc9110#section-15.5.5',
        title: 'Not Found',
        status: 404,
      },
      { status: 404, statusText: 'Not Found' },
    );
    await harness.fixture.whenStable();
    expect(alertText()).toBe(NOT_FOUND_MESSAGE);
  });

  // Regression for the "3 requests for one 500" report: the page itself loads once.
  // Three GETs with a real 500 means the page loaded once and Try again was clicked twice.
  it('a real API 500: one page load sends ONE request, and each Try again sends exactly one more', async () => {
    await harness.navigateByUrl('/');
    http.expectOne(isQuotesGet).flush({ title: 'boom', status: 500 }, REAL_500);
    await harness.fixture.whenStable();
    await waitForRetry();
    http.expectNone(isQuotesGet); // no retry, no second load
    expect(alertText()).toBe(SERVER_MESSAGE);

    for (let click = 1; click <= 2; click++) {
      clickTryAgain();
      await harness.fixture.whenStable();
      http.expectOne(isQuotesGet).flush({ title: 'boom', status: 500 }, REAL_500);
      await harness.fixture.whenStable();
      await waitForRetry();
      http.expectNone(isQuotesGet);
    }
    expect(alertText()).toBe(SERVER_MESSAGE);
  });

  it('API down (dev proxy 500, text/plain): Home retries the GET twice, then shows the network message', async () => {
    await harness.navigateByUrl('/');
    http.expectOne(isQuotesGet).flush('', PROXY_DOWN); // first attempt
    await waitForRetry();
    http.expectOne(isQuotesGet).flush('', PROXY_DOWN); // retry 1
    await waitForRetry();
    http.expectOne(isQuotesGet).flush('', PROXY_DOWN); // retry 2
    await harness.fixture.whenStable();
    await waitForRetry();
    http.expectNone(isQuotesGet);

    expect(alertText()).toBe(NETWORK_MESSAGE);
    expect(alertText()).not.toBe(SERVER_MESSAGE);
  });
});
