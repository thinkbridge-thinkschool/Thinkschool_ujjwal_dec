import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject, switchMap } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { AppError } from './app-error';
import { appInterceptors } from './interceptors';
import { RETRY_CONFIG } from './retry.interceptor';

const URL = '/api/quotes';
const PROBLEM_JSON = { 'Content-Type': 'application/problem+json' };

describe('retryInterceptor (in the app interceptor chain)', () => {
  let http: HttpClient;
  let controller: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors(appInterceptors)), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    controller.verify();
    vi.useRealTimers();
  });

  /** A real API error: ProblemDetails with Content-Type application/problem+json. */
  function fail(req: TestRequest, status: number): void {
    if (status === 0) {
      req.error(new ProgressEvent('error'), { status: 0, statusText: '' });
    } else {
      req.flush({ title: 'x', status }, { status, statusText: 'Error', headers: PROBLEM_JSON });
    }
  }

  /** What the Angular dev proxy sends when the API is down: 500, text/plain, empty body. */
  function proxyDown(req: TestRequest): void {
    req.flush('', {
      status: 500,
      statusText: 'Internal Server Error',
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  function subscribe(method: string): { result: () => unknown; error: () => unknown } {
    let result: unknown;
    let error: unknown;
    http.request(method, URL).subscribe({ next: (r) => (result = r), error: (e) => (error = e) });
    return { result: () => result, error: () => error };
  }

  it('GET 503 then 200 succeeds after one retry', () => {
    const call = subscribe('GET');
    fail(controller.expectOne(URL), 503);
    vi.advanceTimersByTime(300);
    controller.expectOne(URL).flush([{ id: 1 }]);

    expect(call.result()).toEqual([{ id: 1 }]);
    expect(call.error()).toBeUndefined();
  });

  it('GET 503 three times fails with AppError kind "server" after exactly 2 retries', () => {
    const call = subscribe('GET');
    fail(controller.expectOne(URL), 503);
    vi.advanceTimersByTime(300);
    fail(controller.expectOne(URL), 503);
    vi.advanceTimersByTime(600);
    fail(controller.expectOne(URL), 503);

    vi.advanceTimersByTime(10_000);
    controller.expectNone(URL); // no third retry

    const error = call.error();
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).kind).toBe('server');
    expect((error as AppError).status).toBe(503);
  });

  it('waits 300 ms before the first retry and 600 ms before the second', () => {
    subscribe('GET');
    fail(controller.expectOne(URL), 503);

    vi.advanceTimersByTime(299);
    controller.expectNone(URL);
    vi.advanceTimersByTime(1);
    fail(controller.expectOne(URL), 503);

    vi.advanceTimersByTime(599);
    controller.expectNone(URL);
    vi.advanceTimersByTime(1);
    controller.expectOne(URL).flush([]);
  });

  it.each([0, 502, 504])('retries GET on transient status %s', (status: number) => {
    const call = subscribe('GET');
    fail(controller.expectOne(URL), status);
    vi.advanceTimersByTime(300);
    controller.expectOne(URL).flush([]);
    expect(call.result()).toEqual([]);
  });

  it('proxy-style 500 (API down): GET is retried twice, 300 ms then 600 ms, then fails as "network"', () => {
    const call = subscribe('GET');
    proxyDown(controller.expectOne(URL));
    vi.advanceTimersByTime(299);
    controller.expectNone(URL);
    vi.advanceTimersByTime(1);
    proxyDown(controller.expectOne(URL));
    vi.advanceTimersByTime(599);
    controller.expectNone(URL);
    vi.advanceTimersByTime(1);
    proxyDown(controller.expectOne(URL));

    vi.advanceTimersByTime(10_000);
    controller.expectNone(URL);
    const error = call.error() as AppError;
    expect(error).toBeInstanceOf(AppError);
    expect(error.kind).toBe('network');
    expect(error.status).toBe(500);
  });

  it('proxy-style 500 then 200: GET succeeds once the API is back', () => {
    const call = subscribe('GET');
    proxyDown(controller.expectOne(URL));
    vi.advanceTimersByTime(300);
    controller.expectOne(URL).flush([{ id: 1 }]);
    expect(call.result()).toEqual([{ id: 1 }]);
  });

  it('real API 500 with application/problem+json is "server" and NOT retried', () => {
    const call = subscribe('GET');
    controller
      .expectOne(URL)
      .flush(
        { title: 'An error occurred while processing your request.', status: 500 },
        { status: 500, statusText: 'Internal Server Error', headers: PROBLEM_JSON },
      );
    vi.advanceTimersByTime(10_000);
    controller.expectNone(URL);
    expect((call.error() as AppError).kind).toBe('server');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'does not retry %s on a proxy-style 500',
    (method: string) => {
      const call = subscribe(method);
      proxyDown(controller.expectOne(URL));
      vi.advanceTimersByTime(10_000);
      controller.expectNone(URL);
      expect((call.error() as AppError).kind).toBe('network');
    },
  );

  it('retries HEAD as well', () => {
    subscribe('HEAD');
    fail(controller.expectOne(URL), 503);
    vi.advanceTimersByTime(300);
    controller.expectOne(URL).flush(null);
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('does not retry %s on 503', (method: string) => {
    const call = subscribe(method);
    fail(controller.expectOne(URL), 503);
    vi.advanceTimersByTime(10_000);
    controller.expectNone(URL);
    expect((call.error() as AppError).kind).toBe('server');
  });

  it.each([
    [400, 'validation'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [500, 'server'],
  ])('does not retry GET %s', (status: number, kind: string) => {
    const call = subscribe('GET');
    fail(controller.expectOne(URL), status);
    vi.advanceTimersByTime(10_000);
    controller.expectNone(URL);
    expect((call.error() as AppError).kind).toBe(kind);
  });

  it('unsubscribing during the backoff sends no more requests', () => {
    let errored = false;
    const sub = http.get(URL).subscribe({ error: () => (errored = true) });
    fail(controller.expectOne(URL), 503);

    vi.advanceTimersByTime(100);
    sub.unsubscribe();
    vi.advanceTimersByTime(10_000);

    controller.expectNone(URL);
    expect(errored).toBe(false);
  });

  it("a switchMap moving to a new request stops the old one's pending retries", () => {
    const pages = new Subject<number>();
    const results: unknown[] = [];
    pages
      .pipe(switchMap((page) => http.get(URL, { params: { page } })))
      .subscribe((r) => results.push(r));

    pages.next(1);
    fail(controller.expectOne(`${URL}?page=1`), 503);
    pages.next(2); // during page 1's backoff
    controller.expectOne(`${URL}?page=2`).flush(['page 2']);

    vi.advanceTimersByTime(10_000);
    controller.expectNone(`${URL}?page=1`);
    expect(results).toEqual([['page 2']]);
  });

  it('each retry carries the current Bearer token (auth runs per attempt)', () => {
    const auth = TestBed.inject(AuthService);
    auth.login('someone@example.test', 'not-a-real-password').subscribe();
    controller
      .expectOne('/api/auth/login')
      .flush({ access_token: 'token-1', refresh_token: 'r', expires_in: 60 });

    subscribe('GET');
    const first = controller.expectOne(URL);
    expect(first.request.headers.get('Authorization')).toBe('Bearer token-1');
    fail(first, 503);

    auth.clearSession(); // the session ends during the backoff
    vi.advanceTimersByTime(300);
    const retry = controller.expectOne(URL);
    expect(retry.request.headers.has('Authorization')).toBe(false);
    retry.flush([]);
  });
});

describe('RETRY_CONFIG', () => {
  afterEach(() => vi.useRealTimers());

  it('can change the number of retries and the base delay', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        { provide: RETRY_CONFIG, useValue: { maxRetries: 1, baseDelayMs: 10 } },
      ],
    });
    const http = TestBed.inject(HttpClient);
    const controller = TestBed.inject(HttpTestingController);
    let error: unknown;
    http.get(URL).subscribe({ error: (e) => (error = e) });

    controller.expectOne(URL).flush(null, { status: 503, statusText: 'Unavailable' });
    vi.advanceTimersByTime(10);
    controller
      .expectOne(URL)
      .flush({ title: 'x' }, { status: 503, statusText: 'Unavailable', headers: PROBLEM_JSON });
    vi.advanceTimersByTime(1_000);
    controller.verify();
    expect((error as AppError).kind).toBe('server');
  });
});
