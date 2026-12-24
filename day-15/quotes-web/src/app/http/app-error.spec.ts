import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import {
  AppError,
  FORBIDDEN_MESSAGE,
  NETWORK_MESSAGE,
  NOT_FOUND_MESSAGE,
  SERVER_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  VALIDATION_MESSAGE,
  asAppError,
  readProblemDetails,
} from './app-error';
import { errorInterceptor } from './error.interceptor';

const TITLE = 'One or more validation errors occurred.';
const PROBLEM_JSON = { 'Content-Type': 'application/problem+json' };
const TEXT_PLAIN = { 'Content-Type': 'text/plain' };

/** Real bodies captured from day-12/QuotesApi (see contract/quotes-api.contract.spec.ts). */
const PAGE_PROBLEM = {
  type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
  title: TITLE,
  status: 400,
  errors: { page: ['page must be 1 or greater.'] },
  traceId: '00-abc-def-01',
};

describe('errorInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => controller.verify());

  function failWith(
    body: unknown,
    status: number,
    statusText = 'Error',
    headers: Record<string, string> = PROBLEM_JSON,
  ): AppError {
    let error: unknown;
    http.get('/api/quotes').subscribe({ error: (e) => (error = e) });
    const req = controller.expectOne('/api/quotes');
    if (status === 0) {
      req.error(new ProgressEvent('error'), { status: 0, statusText: '' });
    } else {
      req.flush(body as string, { status, statusText, headers });
    }
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }

  it('ValidationProblemDetails -> validation, with fieldErrors and the first server message', () => {
    const error = failWith(PAGE_PROBLEM, 400, 'Bad Request');
    expect(error.kind).toBe('validation');
    expect(error.status).toBe(400);
    expect(error.message).toBe('page must be 1 or greater.');
    expect(error.fieldErrors).toEqual({ page: ['page must be 1 or greater.'] });
    expect(error.fieldError('page')).toBe('page must be 1 or greater.');
    expect(error.problem?.title).toBe(TITLE);
  });

  it('keeps every field for the create forms', () => {
    const body = { title: TITLE, status: 400, errors: { author: ['a'], text: ['t'] } };
    const error = failWith(body, 400);
    expect(error.fieldError('author')).toBe('a');
    expect(error.fieldError('text')).toBe('t');
  });

  it('400 without errors uses detail, then the generic message', () => {
    expect(failWith({ title: TITLE, detail: 'Size is odd.' }, 400).message).toBe('Size is odd.');
    const noDetail = failWith({ title: TITLE }, 400);
    expect(noDetail.message).toBe(VALIDATION_MESSAGE);
    expect(noDetail.fieldErrors).toBeUndefined();
  });

  it.each([
    [401, 'unauthorized', UNAUTHORIZED_MESSAGE],
    [403, 'forbidden', FORBIDDEN_MESSAGE],
    [404, 'not-found', NOT_FOUND_MESSAGE],
    [500, 'server', SERVER_MESSAGE],
    [502, 'server', SERVER_MESSAGE],
    [503, 'server', SERVER_MESSAGE],
  ])('%s -> %s', (status: number, kind: string, message: string) => {
    const error = failWith({ title: 'x', status }, status);
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
    expect(error.message).toBe(message);
    expect(error.fieldErrors).toBeUndefined();
  });

  it('proxy-style 500 (text/plain, empty body: API down) -> network, not server', () => {
    const error = failWith('', 500, 'Internal Server Error', TEXT_PLAIN);
    expect(error.kind).toBe('network');
    expect(error.status).toBe(500);
    expect(error.message).toBe(NETWORK_MESSAGE);
    expect(error.message).toContain('http://localhost:5143'); // tests run in dev mode
  });

  it('a 5xx JSON body WITHOUT application/problem+json is not trusted as ProblemDetails -> network', () => {
    const headers = { 'Content-Type': 'application/json' };
    expect(failWith({ title: 'Gateway Timeout' }, 504, 'Gateway Timeout', headers).kind).toBe(
      'network',
    );
  });

  it('application/problem+json with a non-object body is not ProblemDetails -> network', () => {
    expect(failWith('', 500, 'Internal Server Error', PROBLEM_JSON).kind).toBe('network');
  });

  it('real API 500 (application/problem+json) -> server', () => {
    const body = { title: 'An error occurred while processing your request.', status: 500 };
    const error = failWith(body, 500, 'Internal Server Error');
    expect(error.kind).toBe('server');
    expect(error.message).toBe(SERVER_MESSAGE);
    expect(error.problem?.title).toBe(body.title);
  });

  it('status 0 -> network', () => {
    const error = failWith(null, 0);
    expect(error.kind).toBe('network');
    expect(error.status).toBe(0);
    expect(error.message).toBe(NETWORK_MESSAGE);
    expect(error.problem).toBeUndefined();
  });

  it.each([
    ['an HTML page', '<html><body>Bad Gateway</body></html>', 502, 'network'],
    ['plain text', 'oops', 400, 'validation'],
    ['an empty body', '', 500, 'network'],
    ['null', null, 404, 'not-found'],
  ])(
    'a non-JSON body (%s) still maps safely',
    (_label: string, body: unknown, status: number, kind: string) => {
      const error = failWith(body, status, 'Error', TEXT_PLAIN);
      expect(error.kind).toBe(kind);
      expect(error.problem).toBeUndefined();
      expect(error.fieldErrors).toBeUndefined();
      expect(error.message.length).toBeGreaterThan(0);
    },
  );

  it('a malformed errors member is dropped, not thrown on', () => {
    const error = failWith({ title: TITLE, errors: 'size is wrong' }, 400);
    expect(error.kind).toBe('validation');
    expect(error.fieldErrors).toBeUndefined();
    expect(error.message).toBe(VALIDATION_MESSAGE);
  });

  it('passes successful responses through untouched', () => {
    let result: unknown;
    http.get('/api/quotes').subscribe((r) => (result = r));
    controller.expectOne('/api/quotes').flush([{ id: 1 }]);
    expect(result).toEqual([{ id: 1 }]);
  });
});

describe('asAppError', () => {
  it('returns an AppError unchanged', () => {
    const error = new AppError({ kind: 'forbidden', status: 403, message: 'm' });
    expect(asAppError(error)).toBe(error);
  });

  it('maps a raw HttpErrorResponse (no interceptor registered)', () => {
    const error = asAppError(new HttpErrorResponse({ status: 404, statusText: 'Not Found' }));
    expect(error?.kind).toBe('not-found');
  });

  it('returns null for errors that did not come from HTTP', () => {
    expect(asAppError(new TypeError('boom'))).toBeNull();
    expect(asAppError('nope')).toBeNull();
  });
});

describe('readProblemDetails', () => {
  it('reads a well-formed validation ProblemDetails', () => {
    expect(readProblemDetails(PAGE_PROBLEM)).toEqual({
      type: PAGE_PROBLEM.type,
      title: TITLE,
      status: 400,
      errors: PAGE_PROBLEM.errors,
    });
  });

  it('returns an empty object for an object with none of the fields', () => {
    expect(readProblemDetails({ traceId: 'x' })).toEqual({});
  });

  it.each([
    ['null', null],
    ['an empty string', ''],
    ['a number', 500],
    ['an array', [TITLE]],
  ])('returns null for %s', (_label: string, body: unknown) => {
    expect(readProblemDetails(body)).toBeNull();
  });

  it.each([
    ['a numeric title', { title: 42, detail: 'd' }, { detail: 'd' }],
    ['a non-string detail', { title: TITLE, detail: { text: 'x' } }, { title: TITLE }],
    ['errors as a string', { title: TITLE, errors: 'size is wrong' }, { title: TITLE }],
    ['errors as an array of objects', { title: TITLE, errors: [{ size: 'x' }] }, { title: TITLE }],
    ['errors with a non-array value', { title: TITLE, errors: { size: 'x' } }, { title: TITLE }],
    [
      'errors with a non-string message',
      { title: TITLE, errors: { size: [101] } },
      { title: TITLE },
    ],
  ])('drops only the bad field for %s', (_label: string, body: unknown, expected: object) => {
    expect(readProblemDetails(body)).toEqual(expected);
  });
});
