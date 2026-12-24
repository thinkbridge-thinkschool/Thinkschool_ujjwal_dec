import { AppError, NOT_FOUND_MESSAGE } from '../http/app-error';
import { parseQuoteId } from '../quotes/quote-id';

/** GET /api/collections: one of the caller's collections (CollectionQueries.cs CollectionSummary). */
export interface CollectionSummary {
  id: number;
  name: string;
  /** Live quotes only: soft-deleted quotes are not counted (same rule as the view). */
  quoteCount: number;
}

/** POST /api/collections, GET /{id}, POST /{id}/items (Collection.cs CollectionResponse). */
export interface CollectionDetail {
  id: number;
  name: string;
  ownerId: string;
  items: { quoteId: number; addedAt: string }[];
}

/** One quote on the collection screen (CollectionQueries.cs CollectionQuoteView). */
export interface CollectionQuote {
  quoteId: number;
  text: string;
  author: string;
  addedAt: string;
}

/** GET /{id}/view and /{id}/view-dapper (CollectionQueries.cs CollectionView). */
export interface CollectionView {
  id: number;
  name: string;
  quotes: CollectionQuote[];
  quoteCount: number;
}

/**
 * Where the collection screen reads from. All three return the same screen:
 * - ef:       GET /{id}/view         (EF read model, one query)
 * - dapper:   GET /{id}/view-dapper  (same read model, hand-written SQL)
 * - entities: GET /{id} + GET /{id}/quotes (the aggregate and the full quotes, joined here)
 */
export type CollectionSource = 'ef' | 'dapper' | 'entities';

export const COLLECTION_SOURCES: readonly {
  value: CollectionSource;
  label: string;
  endpoint: string;
}[] = [
  { value: 'ef', label: 'EF', endpoint: 'GET /api/collections/{id}/view' },
  { value: 'dapper', label: 'Dapper', endpoint: 'GET /api/collections/{id}/view-dapper' },
  { value: 'entities', label: 'Entities', endpoint: 'GET /api/collections/{id} + /{id}/quotes' },
];

/** Collection.cs: the name is trimmed, then must be 3-80 characters. */
export const NAME_MIN = 3;
export const NAME_MAX = 80;
export const NAME_MESSAGE = `name must be ${NAME_MIN}-${NAME_MAX} characters.`;

export function nameError(value: string): string | null {
  const length = value.trim().length;
  return length >= NAME_MIN && length <= NAME_MAX ? null : NAME_MESSAGE;
}

/** Same {id:int} route rule as quotes: 1..Int32.MaxValue, digits only. */
export const parseCollectionId = parseQuoteId;

/**
 * Not found and not yours look the same: the API answers 404 for a collection
 * owned by someone else, so nobody can probe which ids exist.
 */
export const COLLECTION_NOT_FOUND_MESSAGE = "This collection doesn't exist, or it isn't yours.";
export const COLLECTION_FORBIDDEN_MESSAGE = 'Your account is not allowed to change collections.';
export const COLLECTIONS_LOGIN_MESSAGE = 'Please log in to use your collections.';

/** A collection call's AppError as a sentence for this feature. */
export function collectionMessage(error: AppError): string {
  switch (error.kind) {
    case 'not-found':
      return COLLECTION_NOT_FOUND_MESSAGE;
    case 'forbidden':
      return COLLECTION_FORBIDDEN_MESSAGE;
    case 'unauthorized':
      return COLLECTIONS_LOGIN_MESSAGE;
    default:
      return error.message;
  }
}

/** POST /{id}/items: the domain rules (Collection.AddItem) and the handler answer 400 on quoteId. */
export function addItemMessage(error: AppError, collectionName: string): string {
  const quoteIdError = error.kind === 'validation' ? error.fieldError('quoteId') : undefined;
  if (quoteIdError !== undefined) {
    if (/already in this collection/i.test(quoteIdError)) {
      return `This quote is already in “${collectionName}”.`;
    }
    if (/does not exist/i.test(quoteIdError)) {
      return NOT_FOUND_MESSAGE;
    }
    return quoteIdError; // e.g. "A collection can hold at most 50 quotes."
  }
  return collectionMessage(error);
}
