import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  NavigationStart,
  RedirectCommand,
  Router,
  RouterStateSnapshot,
  convertToParamMap,
  provideRouter,
  withComponentInputBinding,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
import { appInterceptors } from '../http/interceptors';
import { MAX_QUOTE_ID, canonicalQuoteIdGuard, parseQuoteId } from '../quotes/quote-id';
import { QuoteTransitionService } from '../quotes/quote-transition';
import { quote } from '../testing/test-quotes';

describe('parseQuoteId (the API route is /api/quotes/{id:int})', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    ['2147483647', MAX_QUOTE_ID],
    // int.TryParse accepts leading zeros, and so does the API's {id:int}.
    ['007', 7],
    ['0000000007', 7],
    ['02147483647', MAX_QUOTE_ID],
    ['000000000000000000042', 42],
  ])('%s -> %s', (value, expected) => {
    expect(parseQuoteId(value)).toBe(expected);
  });

  it.each([
    'abc',
    '0',
    '000',
    '-1',
    '-0',
    '1.5',
    '+5',
    ' 5',
    '5 ',
    '\t5',
    '0x7',
    '\uFF17', // full-width 7
    '\u0667', // Arabic-Indic 7
    '1e3',
    '',
    '2147483648',
    '02147483648',
    '99999999999',
    '123456789012345678901',
  ])('%j is not a valid quote id', (value) => {
    expect(parseQuoteId(value)).toBeNull();
  });

  it('the limit is Int32.MaxValue', () => {
    expect(MAX_QUOTE_ID).toBe(2 ** 31 - 1);
  });
});

describe('canonicalQuoteIdGuard', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  const run = (id: string, url: string) =>
    TestBed.runInInjectionContext(() =>
      canonicalQuoteIdGuard(
        { paramMap: convertToParamMap({ id }) } as ActivatedRouteSnapshot,
        { url } as RouterStateSnapshot,
      ),
    );

  it('redirects 007 to /quotes/7 with replaceUrl, keeping query and fragment', () => {
    const result = run('007', '/quotes/007?from=list#top');
    expect(result).toBeInstanceOf(RedirectCommand);
    const command = result as RedirectCommand;
    expect(TestBed.inject(Router).serializeUrl(command.redirectTo)).toBe('/quotes/7?from=list#top');
    expect(command.navigationBehaviorOptions).toEqual({ replaceUrl: true });
  });

  it.each(['7', '2147483647', 'abc', '0', '000', '+7', '02147483648'])(
    '%s passes through (canonical, or invalid and left to the page)',
    (id) => {
      expect(run(id, `/quotes/${id}`)).toBe(true);
    },
  );
});

function navigationStarts(router: Router): string[] {
  const urls: string[] = [];
  router.events.subscribe((e) => {
    if (e instanceof NavigationStart) urls.push(e.url);
  });
  return urls;
}

describe('/quotes/:id on the real routes', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  const alertText = () =>
    harness.routeNativeElement?.querySelector('[role="alert"]')?.textContent?.trim();

  it('a valid id calls GET /api/quotes/{id} and shows that quote', async () => {
    await harness.navigateByUrl('/quotes/42');
    http.expectOne('/api/quotes/42').flush(quote(42));
    await harness.fixture.whenStable();
    expect(harness.routeNativeElement?.querySelector('blockquote')?.textContent).toContain(
      'Quote text 42',
    );
  });

  it('the largest int id is still sent to the API', async () => {
    await harness.navigateByUrl('/quotes/2147483647');
    http.expectOne('/api/quotes/2147483647').flush(null, { status: 404, statusText: 'Not Found' });
    await harness.fixture.whenStable();
    expect(alertText()).toBe('This quote no longer exists.');
  });

  it.each([
    ['007', '/quotes/7'],
    ['0000000007', '/quotes/7'],
    ['007?from=list#top', '/quotes/7?from=list#top'],
  ])(
    '%s redirects to %s (replaceUrl) and sends exactly one GET /api/quotes/7',
    async (raw, canonical) => {
      const router = TestBed.inject(Router);
      const starts = navigationStarts(router);
      await harness.navigateByUrl(`/quotes/${raw}`);
      // Exactly one request, for 7: expectOne fails on zero or several matches,
      // and the match function catches any request at all.
      const req = http.expectOne(() => true);
      expect(req.request.method).toBe('GET');
      expect(req.request.url).toBe('/api/quotes/7');
      req.flush(quote(7));
      await harness.fixture.whenStable();

      expect(router.url).toBe(canonical);
      const page = harness.routeNativeElement!;
      expect(page.querySelector('h2')?.textContent?.trim()).toBe('Quote 7');
      expect(page.querySelector('blockquote')?.textContent).toContain('Quote text 7');
      expect(page.querySelector('blockquote')?.getAttribute('style')).toContain('quote-text-7');
      expect(TestBed.inject(QuoteTransitionService).activeId()).toBe(7);
      // The requested URL, then the guard's redirect to the canonical one.
      expect(starts).toEqual([`/quotes/${raw}`, canonical]);
    },
  );

  it('a canonical id is not redirected', async () => {
    const router = TestBed.inject(Router);
    const starts = navigationStarts(router);
    await harness.navigateByUrl('/quotes/7');
    http.expectOne('/api/quotes/7').flush(quote(7));
    expect(router.url).toBe('/quotes/7');
    expect(starts).toEqual(['/quotes/7']);
  });

  it.each([
    'abc',
    '0',
    '000',
    '-1',
    '1.5',
    '+7',
    '2147483648',
    '02147483648',
    '99999999999999999999',
  ])('%s shows the invalid-id message and sends NO request', async (id) => {
    await harness.navigateByUrl(`/quotes/${id}`);
    await harness.fixture.whenStable();
    expect(alertText()).toBe(`"${id}" is not a valid quote id.`);
    http.expectNone(() => true);
  });
});
