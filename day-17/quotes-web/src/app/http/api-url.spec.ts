import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AuthService } from '../auth/auth.service';
import { AuthorStatsService } from '../authors/author-stats.service';
import { CollectionsService } from '../collections/collections.service';
import { QuoteService } from '../quotes/quote.service';
import { API_BASE_URL, apiPathOf, normalizeApiBase } from './api-url';
import { AppError } from './app-error';
import { appInterceptors } from './interceptors';
import { RETRY_CONFIG } from './retry.interceptor';

const API = 'https://quotes-api.lemonhill-89eb54ab.eastasia.azurecontainerapps.io';

describe('apiPathOf', () => {
  it('dev (base ""): only relative /api URLs are the API', () => {
    expect(apiPathOf('/api/quotes?page=1', '')).toBe('/api/quotes');
    expect(apiPathOf('/api', '')).toBe('/api');
    expect(apiPathOf('/apix', '')).toBeNull();
    expect(apiPathOf('/assets/x.json', '')).toBeNull();
    expect(apiPathOf('//evil.example/api/quotes', '')).toBeNull();
    expect(apiPathOf(`${API}/api/quotes`, '')).toBeNull();
  });

  it('production: only the exact API origin is the API', () => {
    expect(apiPathOf(`${API}/api/quotes/7`, API)).toBe('/api/quotes/7');
    expect(apiPathOf(`${API.toUpperCase()}/api/quotes`, API)).toBe('/api/quotes'); // host is case-insensitive
    expect(apiPathOf(`${API}:443/api/quotes`, API)).toBe('/api/quotes'); // default port
  });

  it.each([
    ['relative /api (the static site itself)', '/api/quotes'],
    ['another origin', 'https://evil.example/api/quotes'],
    ['a look-alike host', `${API}.evil.example/api/quotes`],
    ['user@host trick', `${API}@evil.example/api/quotes`],
    ['plain http', API.replace('https:', 'http:') + '/api/quotes'],
    ['another port', `${API}:8443/api/quotes`],
    ['not /api on the API host', `${API}/health`],
    ['garbage', 'http://['],
  ])('production: %s is not the API', (_label, url) => {
    expect(apiPathOf(url, API)).toBeNull();
  });

  it('normalizeApiBase keeps "" and reduces a URL to its origin', () => {
    expect(normalizeApiBase('')).toBe('');
    expect(normalizeApiBase(`  ${API}/  `)).toBe(API);
    expect(normalizeApiBase(`${API}/some/path`)).toBe(API);
  });
});

describe('production API base (absolute URL) through the app interceptor chain', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: `${API}/` },
        { provide: RETRY_CONFIG, useValue: { maxRetries: 1, baseDelayMs: 0 } },
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => controller.verify());

  function logIn(access = 'access-1', refresh = 'refresh-1'): void {
    auth.login('me@example.test', 'pw').subscribe();
    const req = controller.expectOne(`${API}/api/auth/login`);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({ access_token: access, refresh_token: refresh, expires_in: 60 });
  }

  it('every service calls the absolute API URL', () => {
    TestBed.inject(QuoteService).getQuoteCount().subscribe();
    TestBed.inject(QuoteService).getQuotes(2, 5).subscribe();
    TestBed.inject(AuthorStatsService).getStats().subscribe();
    TestBed.inject(CollectionsService).list().subscribe();
    TestBed.inject(CollectionsService).view(3, 'dapper').subscribe();

    controller.expectOne(`${API}/api/quotes/count`).flush({ count: 1 });
    controller.expectOne(`${API}/api/quotes?page=2&size=5`).flush([]);
    controller.expectOne(`${API}/api/authors/stats`).flush([]);
    controller.expectOne(`${API}/api/collections`).flush([]);
    controller.expectOne(`${API}/api/collections/3/view-dapper`).flush({ id: 3, name: 'n', quotes: [] });
  });

  it('adds the Bearer token to the API origin only', () => {
    logIn('token-123');
    for (const url of [
      `${API}/api/quotes`,
      '/api/quotes',
      'https://evil.example/api/quotes',
      `${API}.evil.example/api/quotes`,
    ]) {
      http.get(url).subscribe();
    }
    const sent = (url: string) => controller.expectOne(url).request.headers.get('Authorization');
    expect(sent(`${API}/api/quotes`)).toBe('Bearer token-123');
    expect(sent('/api/quotes')).toBeNull();
    expect(sent('https://evil.example/api/quotes')).toBeNull();
    expect(sent(`${API}.evil.example/api/quotes`)).toBeNull();
  });

  it('refresh-on-401 works on the absolute URL: one refresh, then the request is repeated', () => {
    logIn('old', 'refresh-1');
    let result: unknown;
    TestBed.inject(CollectionsService).list().subscribe((v) => (result = v));

    controller.expectOne(`${API}/api/collections`).flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = controller.expectOne(`${API}/api/auth/refresh`);
    expect(refresh.request.body).toEqual({ refresh_token: 'refresh-1' });
    refresh.flush({ access_token: 'new', refresh_token: 'refresh-2', expires_in: 60 });

    const repeated = controller.expectOne(`${API}/api/collections`);
    expect(repeated.request.headers.get('Authorization')).toBe('Bearer new');
    repeated.flush([{ id: 1, name: 'n', quoteCount: 0 }]);
    expect(result).toEqual([{ id: 1, name: 'n', quoteCount: 0 }]);
  });

  it('a 401 from another origin never triggers a refresh (and never sends the refresh token there)', () => {
    logIn();
    let error: unknown;
    http.get('https://evil.example/api/quotes').subscribe({ error: (e: unknown) => (error = e) });
    controller.expectOne('https://evil.example/api/quotes').flush(null, { status: 401, statusText: 'Unauthorized' });

    controller.expectNone(`${API}/api/auth/refresh`);
    expect(error).toBeInstanceOf(AppError);
  });

  it('transient errors on the absolute URL are retried', async () => {
    let result: unknown;
    TestBed.inject(QuoteService).getQuoteCount().subscribe((v) => (result = v));
    controller
      .expectOne(`${API}/api/quotes/count`)
      .flush({ title: 'down' }, { status: 503, statusText: 'Service Unavailable' });
    await new Promise((resolve) => setTimeout(resolve, 0)); // the 0 ms backoff
    controller.expectOne(`${API}/api/quotes/count`).flush({ count: 4 });
    expect(result).toBe(4);
  });
});
