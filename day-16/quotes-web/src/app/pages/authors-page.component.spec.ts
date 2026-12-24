import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
import { RETRY_CONFIG } from '../http/retry.interceptor';
import { appInterceptors } from '../http/interceptors';

describe('/authors (GET /api/authors/stats)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideRouter(routes),
        { provide: RETRY_CONFIG, useValue: { maxRetries: 0, baseDelayMs: 1 } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/authors');
  });

  afterEach(() => http.verify());

  const root = () => harness.routeNativeElement as HTMLElement;
  const stable = () => harness.fixture.whenStable();

  it('is anonymous: one GET, aria-busy with a loading status while it loads', () => {
    const req = http.expectOne('/api/authors/stats');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(root().querySelector('[aria-busy="true"] [role="status"]')?.textContent).toContain(
      'Loading authors',
    );
    req.flush([]);
  });

  it('shows a table of author, quote count, latest quote and its date (read as UTC)', async () => {
    http.expectOne('/api/authors/stats').flush([
      {
        author: 'Ada Lovelace',
        quoteCount: 2,
        latestQuote: 'The Analytical Engine weaves.',
        latestAt: '2026-12-10T23:30:00',
      },
      {
        author: 'Mark Twain',
        quoteCount: 1,
        latestQuote: 'Get started.',
        latestAt: '2026-12-11T08:00:00.123Z',
      },
    ]);
    await stable();

    const headers = [...root().querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(headers).toEqual(['Author', 'Quotes', 'Latest quote', 'Added']);
    const rows = [...root().querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    const cells = (row: Element) => [...row.children].map((c) => c.textContent?.trim());
    expect(cells(rows[0]).slice(0, 3)).toEqual([
      'Ada Lovelace',
      '2',
      '“The Analytical Engine weaves.”',
    ]);
    // A createdAt without a timezone is UTC, like everywhere else in the app.
    expect(rows[0].querySelector('time')?.getAttribute('datetime')).toBe('2026-12-10T23:30:00Z');
    expect(rows[1].querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-12-11T08:00:00.123Z',
    );
    expect(rows[0].querySelector('th')?.getAttribute('scope')).toBe('row');
  });

  it('shows an empty state when there are no authors', async () => {
    http.expectOne('/api/authors/stats').flush([]);
    await stable();
    expect(root().textContent).toContain('No authors yet.');
    expect(root().querySelector('table')).toBeNull();
  });

  it('shows the AppError message in role="alert", and Try again loads again', async () => {
    http.expectOne('/api/authors/stats').flush(
      { title: 'boom', status: 500 },
      {
        status: 500,
        statusText: 'Server Error',
        headers: { 'Content-Type': 'application/problem+json' },
      },
    );
    await stable();
    expect(root().querySelector('[role="alert"]')?.textContent).toContain(
      'Something went wrong on our side',
    );

    root().querySelector<HTMLButtonElement>('.error button')?.click();
    await stable();
    http
      .expectOne('/api/authors/stats')
      .flush([
        { author: 'Ada', quoteCount: 1, latestQuote: 'Hi', latestAt: '2026-12-10T10:00:00' },
      ]);
    await stable();
    expect(root().querySelectorAll('tbody tr')).toHaveLength(1);
  });
});
