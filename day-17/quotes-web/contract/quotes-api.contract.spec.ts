/**
 * Characterization test: pins the REAL Week-1 Quotes API contract as it is
 * today (day-12/QuotesApi). Anonymous calls only; no credentials here.
 *
 *   QuoteEndpoints.cs:10-18  GET /api/quotes  page>=1, 1<=size<=100, else ValidationProblem
 *   QuoteEndpoints.cs:34-35  GET /api/quotes/{id}  404 when missing
 *   QuoteEndpoints.cs:28     POST /api/quotes  RequireAuthorization -> 401 without a token
 *   QuoteEndpoints.cs:38-44  DELETE /api/quotes/{id:int}  RequireAuthorization; {id:int} = Int32
 *                            (int.TryParse: leading zeros, a sign and outer whitespace all match)
 *   CollectionEndpoints.cs   GET /api/collections and every /api/collections/{id}... read need a token
 *   AuthorEndpoints.cs       GET /api/authors/stats  anonymous
 *   AuthEndpoints.cs:21-25   POST /api/auth/login  blank email/password -> ValidationProblem "credentials"
 *   AuthEndpoints.cs         POST /api/auth/register  bad email -> ValidationProblem "email",
 *                            password < 8 chars -> ValidationProblem "password". Only these 400 cases are
 *                            pinned here: a 201 or 409 would create a user in the real database.
 *   Quote.cs:6-11            Id, Author, Text, CreatedAt, IsDeleted, OwnerId (camelCase JSON)
 */
import { beforeAll, describe, expect, it } from 'vitest';

const BASE_URL = process.env['QUOTES_API_URL'] ?? 'http://localhost:5143';
const NOT_RUNNING = 'Start the API first: dotnet run in day-12/QuotesApi';

interface Reply {
  status: number;
  contentType: string;
  body: unknown;
}

async function call(path: string, init?: RequestInit): Promise<Reply> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, init);
  } catch (cause) {
    throw new Error(`${NOT_RUNNING} (could not reach ${BASE_URL})`, { cause });
  }
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text; assertions below will say what was expected
  }
  return { status: res.status, contentType: res.headers.get('content-type') ?? '', body };
}

function postJson(path: string, payload: unknown): Promise<Reply> {
  return call(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Asserts a ValidationProblemDetails body and returns errors[field]. */
function expectValidationProblem(reply: Reply, field: string): string[] {
  expect(reply.status).toBe(400);
  expect(reply.contentType).toMatch(/^application\/problem\+json/);
  expect(isObject(reply.body)).toBe(true);
  const body = reply.body as Record<string, unknown>;
  expect(body['status']).toBe(400);
  expect(typeof body['title']).toBe('string');
  expect((body['title'] as string).length).toBeGreaterThan(0);
  expect(isObject(body['errors'])).toBe(true);
  const messages = (body['errors'] as Record<string, unknown>)[field];
  expect(Array.isArray(messages)).toBe(true);
  const list = messages as unknown[];
  expect(list.length).toBeGreaterThan(0);
  for (const m of list) {
    expect(typeof m).toBe('string');
  }
  return list as string[];
}

describe('Quotes API contract (real API, anonymous)', () => {
  beforeAll(async () => {
    try {
      await fetch(`${BASE_URL}/api/quotes/count`, { signal: AbortSignal.timeout(3000) });
    } catch {
      throw new Error(`${NOT_RUNNING} (nothing answering at ${BASE_URL})`);
    }
  });

  it('a) GET /api/quotes?page=1&size=3 -> 200, array of at most 3 quotes with the expected fields', async () => {
    const reply = await call('/api/quotes?page=1&size=3');
    expect(reply.status).toBe(200);
    expect(reply.contentType).toMatch(/^application\/json/);
    expect(Array.isArray(reply.body)).toBe(true);
    const quotes = reply.body as unknown[];
    expect(quotes.length).toBeLessThanOrEqual(3);
    for (const q of quotes) {
      expect(isObject(q)).toBe(true);
      const quote = q as Record<string, unknown>;
      expect(typeof quote['id']).toBe('number');
      expect(typeof quote['author']).toBe('string');
      expect(typeof quote['text']).toBe('string');
      expect(typeof quote['createdAt']).toBe('string');
      expect(quote).toHaveProperty('ownerId');
    }
  });

  it('b) GET /api/quotes?page=0 -> 400 ValidationProblemDetails with errors.page', async () => {
    const messages = expectValidationProblem(await call('/api/quotes?page=0'), 'page');
    expect(messages[0]).toBe('page must be 1 or greater.');
  });

  it('c) GET /api/quotes?size=101 -> 400 ValidationProblemDetails with errors.size', async () => {
    const messages = expectValidationProblem(await call('/api/quotes?size=101'), 'size');
    expect(messages[0]).toBe('size must be between 1 and 100.');
  });

  it('d) GET /api/quotes/999999999 -> 404', async () => {
    const reply = await call('/api/quotes/999999999');
    expect(reply.status).toBe(404);
  });

  it('e) POST /api/auth/login with empty email/password -> 400 ValidationProblemDetails', async () => {
    const messages = expectValidationProblem(
      await postJson('/api/auth/login', { email: '', password: '' }),
      'credentials',
    );
    expect(messages[0]).toBe('email and password are required.');
  });

  it('f1) POST /api/auth/register with a malformed email -> 400 ValidationProblemDetails "email"', async () => {
    const messages = expectValidationProblem(
      await postJson('/api/auth/register', { email: 'not-an-email', password: 'long-enough-1' }),
      'email',
    );
    expect(messages[0]).toBe('email must be a valid email address.');
  });

  it('f2) POST /api/auth/register with a 7-character password -> 400 ValidationProblemDetails "password"', async () => {
    const messages = expectValidationProblem(
      await postJson('/api/auth/register', { email: 'contract@example.com', password: '1234567' }),
      'password',
    );
    expect(messages[0]).toBe('password must be at least 8 characters.');
  });

  // {id:int} parses the segment as Int32. Anonymous DELETE tells the two cases
  // apart without changing data: a matching route demands auth (401), a
  // segment the constraint rejects matches no route at all (404).
  it('g) {id:int} accepts Int32.MaxValue: DELETE /api/quotes/2147483647 without a token -> 401', async () => {
    const reply = await call('/api/quotes/2147483647', { method: 'DELETE' });
    expect(reply.status).toBe(401);
  });

  it('h) {id:int} rejects Int32.MaxValue + 1: DELETE /api/quotes/2147483648 -> 404 (no route)', async () => {
    const reply = await call('/api/quotes/2147483648', { method: 'DELETE' });
    expect(reply.status).toBe(404);
  });

  // The frontend's parseQuoteId accepts digit strings with leading zeros and
  // redirects them to the canonical id; these cases pin why that is correct.
  it.each(['007', '0000000007', '02147483647'])(
    'i) {id:int} accepts leading zeros: DELETE /api/quotes/%s without a token -> 401',
    async (id) => {
      const reply = await call(`/api/quotes/${id}`, { method: 'DELETE' });
      expect(reply.status).toBe(401);
    },
  );

  it('i) leading zeros keep the Int32 limit: DELETE /api/quotes/02147483648 -> 404 (no route)', async () => {
    const reply = await call('/api/quotes/02147483648', { method: 'DELETE' });
    expect(reply.status).toBe(404);
  });

  it('i) GET /api/quotes/000{id} returns the same quote as /api/quotes/{id}', async () => {
    const list = await call('/api/quotes?page=1&size=1');
    const first = (list.body as Record<string, unknown>[])[0];
    if (!first) return; // empty database: the DELETE cases above still pin the rule
    const id = first['id'] as number;
    const padded = await call(`/api/quotes/000${id}`);
    expect(padded.status).toBe(200);
    expect(padded.body).toEqual((await call(`/api/quotes/${id}`)).body);
  });

  // int.TryParse also allows a sign and surrounding whitespace, so the route
  // matches these too. The frontend deliberately rejects them (see quote-id.ts):
  // this pins that the backend is more lenient, so nothing the frontend sends is refused.
  it.each([
    ['+7', '%2B7'],
    [' 7', '%207'],
    ['7 ', '7%20'],
    ['-7', '-7'],
  ])(
    'j) {id:int} also matches %j: DELETE /api/quotes/%s without a token -> 401',
    async (_raw, segment) => {
      const reply = await call(`/api/quotes/${segment}`, { method: 'DELETE' });
      expect(reply.status).toBe(401);
    },
  );

  it.each(['1.5', '1e3', '0x7', '%EF%BC%97'])(
    'j) {id:int} rejects non-integer forms: DELETE /api/quotes/%s -> 404 (no route)',
    async (segment) => {
      const reply = await call(`/api/quotes/${segment}`, { method: 'DELETE' });
      expect(reply.status).toBe(404);
    },
  );

  // CollectionEndpoints.cs: GET /api/collections lists the caller's own collections, so it needs a token.
  it('k) GET /api/collections without a token -> 401', async () => {
    const reply = await call('/api/collections');
    expect(reply.status).toBe(401);
  });

  // Collections are private: every read of one needs a token (then someone else's answers 404).
  it.each(['', '/quotes', '/view', '/view-dapper'])(
    'k) GET /api/collections/1%s without a token -> 401',
    async (suffix) => {
      const reply = await call(`/api/collections/1${suffix}`);
      expect(reply.status).toBe(401);
    },
  );

  it('l) GET /api/authors/stats -> 200, anonymous, rows of { author, quoteCount, latestQuote, latestAt }', async () => {
    const reply = await call('/api/authors/stats');
    expect(reply.status).toBe(200);
    expect(Array.isArray(reply.body)).toBe(true);
    for (const row of reply.body as Record<string, unknown>[]) {
      expect(typeof row['author']).toBe('string');
      expect(typeof row['quoteCount']).toBe('number');
      expect(typeof row['latestQuote']).toBe('string');
      expect(typeof row['latestAt']).toBe('string');
    }
  });

  it('f) POST /api/quotes without a token -> 401', async () => {
    const reply = await postJson('/api/quotes', { author: 'Contract', text: 'Should be rejected' });
    expect(reply.status).toBe(401);
  });
});
