import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AppError } from '../http/app-error';
import { appInterceptors } from '../http/interceptors';
import { AuthService } from './auth.service';

const unauthorized = { status: 401, statusText: 'Unauthorized' };

describe('refreshInterceptor (in the app interceptor chain)', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors(appInterceptors)), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => controller.verify());

  function logIn(access = 'old-access', refresh = 'refresh-1'): void {
    auth.login('me@example.test', 'pw').subscribe();
    controller
      .expectOne('/api/auth/login')
      .flush({ access_token: access, refresh_token: refresh, expires_in: 60 });
  }

  function refreshRequests(): TestRequest[] {
    return controller.match('/api/auth/refresh');
  }

  /** Subscribes and records what the caller finally gets. */
  function call(method: 'GET' | 'POST' | 'DELETE', url: string) {
    const result: { value?: unknown; error?: unknown } = {};
    http.request(method, url, { body: method === 'POST' ? { a: 1 } : null }).subscribe({
      next: (value) => (result.value = value),
      error: (error: unknown) => (result.error = error),
    });
    return result;
  }

  it('401 -> ONE refresh with the refresh token -> the request is repeated with the new token', () => {
    logIn();
    const result = call('POST', '/api/quotes');

    const first = controller.expectOne('/api/quotes');
    expect(first.request.headers.get('Authorization')).toBe('Bearer old-access');
    first.flush(null, unauthorized);

    const [refresh] = refreshRequests();
    expect(refresh.request.method).toBe('POST');
    expect(refresh.request.body).toEqual({ refresh_token: 'refresh-1' });
    refresh.flush({ access_token: 'new-access', refresh_token: 'refresh-2', expires_in: 60 });

    const repeated = controller.expectOne('/api/quotes');
    expect(repeated.request.method).toBe('POST'); // also non-GET: it never reached the server's logic
    expect(repeated.request.headers.get('Authorization')).toBe('Bearer new-access');
    repeated.flush({ ok: true });

    expect(result.value).toEqual({ ok: true });
    expect(auth.accessToken()).toBe('new-access');
    expect(auth.refreshToken()).toBe('refresh-2'); // rotated
    expect(auth.isLoggedIn()).toBe(true);
  });

  it('concurrent 401s share ONE refresh, then every request is repeated with the new token', () => {
    logIn();
    const results = [
      call('GET', '/api/quotes?page=1'),
      call('GET', '/api/collections'),
      call('DELETE', '/api/quotes/5'),
    ];
    const firsts = controller.match(
      (r) => r.url.startsWith('/api/') && !r.url.startsWith('/api/auth/'),
    );
    expect(firsts).toHaveLength(3);
    for (const req of firsts) req.flush(null, unauthorized);

    const refreshes = refreshRequests();
    expect(refreshes).toHaveLength(1);
    refreshes[0].flush({ access_token: 'new-access', refresh_token: 'refresh-2', expires_in: 60 });

    const repeated = controller.match((r) => !r.url.startsWith('/api/auth/'));
    expect(repeated.map((r) => r.request.urlWithParams).sort()).toEqual(
      ['/api/collections', '/api/quotes/5', '/api/quotes?page=1'].sort(),
    );
    for (const req of repeated) {
      expect(req.request.headers.get('Authorization')).toBe('Bearer new-access');
      req.flush(req.request.method === 'DELETE' ? null : []);
    }
    expect(results.every((r) => r.error === undefined)).toBe(true);
  });

  it('a 401 that arrives AFTER another request already refreshed is repeated without a second refresh', () => {
    logIn();
    call('GET', '/api/a');
    call('GET', '/api/b');
    const [a, b] = [controller.expectOne('/api/a'), controller.expectOne('/api/b')];

    a.flush(null, unauthorized);
    refreshRequests()[0].flush({
      access_token: 'new-access',
      refresh_token: 'refresh-2',
      expires_in: 60,
    });
    controller.expectOne('/api/a').flush({});

    b.flush(null, unauthorized); // sent with the old token, answered late
    expect(refreshRequests()).toHaveLength(0);
    const repeatedB = controller.expectOne('/api/b');
    expect(repeatedB.request.headers.get('Authorization')).toBe('Bearer new-access');
    repeatedB.flush({});
  });

  it('refresh fails -> the session is cleared and the caller gets the ORIGINAL 401 as AppError', () => {
    logIn();
    const result = call('GET', '/api/collections');
    controller.expectOne('/api/collections').flush(null, unauthorized);

    refreshRequests()[0].flush(null, unauthorized); // refresh token expired or revoked

    expect(auth.isLoggedIn()).toBe(false);
    expect(auth.refreshToken()).toBeNull();
    expect(result.error).toBeInstanceOf(AppError);
    expect((result.error as AppError).kind).toBe('unauthorized');
    controller.expectNone('/api/collections'); // not repeated
  });

  it('refresh fails for every waiting request at once, with one refresh call', () => {
    logIn();
    const results = [call('GET', '/api/a'), call('GET', '/api/b')];
    controller.expectOne('/api/a').flush(null, unauthorized);
    controller.expectOne('/api/b').flush(null, unauthorized);

    const refreshes = refreshRequests();
    expect(refreshes).toHaveLength(1);
    refreshes[0].flush(null, { status: 500, statusText: 'Server Error' });

    expect(results.map((r) => (r.error as AppError).kind)).toEqual([
      'unauthorized',
      'unauthorized',
    ]);
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('a 401 on the repeated request goes to the caller: no second refresh, no loop', () => {
    logIn();
    const result = call('GET', '/api/collections');
    controller.expectOne('/api/collections').flush(null, unauthorized);
    refreshRequests()[0].flush({
      access_token: 'new-access',
      refresh_token: 'refresh-2',
      expires_in: 60,
    });

    controller.expectOne('/api/collections').flush(null, unauthorized);

    expect(refreshRequests()).toHaveLength(0);
    expect((result.error as AppError).kind).toBe('unauthorized');
  });

  it('/api/auth/* is never refreshed: a failed login is just a 401', () => {
    const result = call('POST', '/api/auth/login');
    controller.expectOne('/api/auth/login').flush(null, unauthorized);

    expect(refreshRequests()).toHaveLength(0);
    expect((result.error as AppError).kind).toBe('unauthorized');
  });

  it('without a refresh token (never logged in) a 401 passes straight through', () => {
    const result = call('POST', '/api/quotes');
    controller.expectOne('/api/quotes').flush(null, unauthorized);

    expect(refreshRequests()).toHaveLength(0);
    expect((result.error as AppError).kind).toBe('unauthorized');
  });

  it('other errors (403) do not refresh', () => {
    logIn();
    const result = call('DELETE', '/api/quotes/5');
    controller.expectOne('/api/quotes/5').flush(null, { status: 403, statusText: 'Forbidden' });

    expect(refreshRequests()).toHaveLength(0);
    expect((result.error as AppError).kind).toBe('forbidden');
    expect(auth.isLoggedIn()).toBe(true);
  });
});
