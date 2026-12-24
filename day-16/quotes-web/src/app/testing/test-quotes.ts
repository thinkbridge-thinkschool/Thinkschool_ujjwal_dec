import { Quote } from '../quotes/quote';

/** A quote for tests; createdAt has no timezone, like the real API. */
export function quote(id: number, overrides: Partial<Quote> = {}): Quote {
  return {
    id,
    author: `Author ${id}`,
    text: `Quote text ${id}`,
    createdAt: '2026-12-10T11:01:40',
    isDeleted: false,
    ownerId: 'someone-else',
    ...overrides,
  };
}
