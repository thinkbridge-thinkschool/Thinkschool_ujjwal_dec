/**
 * Characterization test: pins the REAL Week-1 Quotes API contract as it is
 * today (day-12/QuotesApi). Anonymous calls only; no credentials here.
 *
 *   QuoteEndpoints.cs:10-18  GET /api/quotes  page>=1, 1<=size<=100, else ValidationProblem
 *   QuoteEndpoints.cs:34-35  GET /api/quotes/{id}  404 when missing
 *   QuoteEndpoints.cs:28     POST /api/quotes  RequireAuthorization -> 401 without a token
 *   AuthEndpoints.cs:21-25   POST /api/auth/login  blank email/password -> ValidationProblem "credentials"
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

  it('f) POST /api/quotes without a token -> 401', async () => {
    const reply = await postJson('/api/quotes', { author: 'Contract', text: 'Should be rejected' });
    expect(reply.status).toBe(401);
  });
});
