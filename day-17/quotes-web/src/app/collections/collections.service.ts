import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map } from 'rxjs';

import { injectApiUrl } from '../http/api-url';
import { Quote } from '../quotes/quote';
import { asUtc } from '../quotes/quote.service';
import {
  CollectionDetail,
  CollectionQuote,
  CollectionSource,
  CollectionSummary,
  CollectionView,
} from './collection';

const BASE = '/api/collections';

function withUtcItems(detail: CollectionDetail): CollectionDetail {
  return { ...detail, items: detail.items.map((i) => ({ ...i, addedAt: asUtc(i.addedAt) })) };
}

function withUtcQuotes(view: CollectionView): CollectionView {
  return { ...view, quotes: view.quotes.map((q) => ({ ...q, addedAt: asUtc(q.addedAt) })) };
}

/**
 * /api/collections. Every call needs a login; the API only ever shows the
 * caller's own collections (someone else's answers 404).
 */
@Injectable({ providedIn: 'root' })
export class CollectionsService {
  private readonly http = inject(HttpClient);
  private readonly base = injectApiUrl()(BASE);

  /** GET /api/collections: the caller's collections, newest first. */
  list(): Observable<CollectionSummary[]> {
    return this.http.get<CollectionSummary[]>(this.base);
  }

  /** POST /api/collections { name }. The owner is taken from the token, not sent. */
  create(name: string): Observable<CollectionDetail> {
    return this.http.post<CollectionDetail>(this.base, { name: name.trim() }).pipe(map(withUtcItems));
  }

  /** GET /api/collections/{id}: the aggregate (name, owner, item ids and when they were added). */
  get(id: number): Observable<CollectionDetail> {
    return this.http.get<CollectionDetail>(`${this.base}/${id}`).pipe(map(withUtcItems));
  }

  /** GET /api/collections/{id}/quotes: the full quotes, in the collection's order. No paging: at most 50. */
  quotes(id: number): Observable<Quote[]> {
    return this.http
      .get<Quote[]>(`${this.base}/${id}/quotes`)
      .pipe(map((quotes) => quotes.map((q) => ({ ...q, createdAt: asUtc(q.createdAt) }))));
  }

  /** The collection screen, from the chosen source; all three give the same CollectionView. */
  view(id: number, source: CollectionSource): Observable<CollectionView> {
    switch (source) {
      case 'ef':
        return this.http.get<CollectionView>(`${this.base}/${id}/view`).pipe(map(withUtcQuotes));
      case 'dapper':
        return this.http.get<CollectionView>(`${this.base}/${id}/view-dapper`).pipe(map(withUtcQuotes));
      case 'entities':
        return forkJoin([this.get(id), this.quotes(id)]).pipe(
          map(([detail, quotes]) => fromEntities(detail, quotes)),
        );
    }
  }

  /** POST /api/collections/{id}/items { quoteId }. */
  addItem(id: number, quoteId: number): Observable<CollectionDetail> {
    return this.http
      .post<CollectionDetail>(`${this.base}/${id}/items`, { quoteId })
      .pipe(map(withUtcItems));
  }

  /** DELETE /api/collections/{id}/items/{quoteId}: 204. */
  removeItem(id: number, quoteId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}/items/${quoteId}`);
  }
}

/**
 * The view built from the aggregate + full quotes: same order and the same
 * soft-delete rule as /view (GET /{id}/quotes already skips deleted quotes).
 */
export function fromEntities(detail: CollectionDetail, quotes: Quote[]): CollectionView {
  const byId = new Map(quotes.map((q) => [q.id, q]));
  const rows: CollectionQuote[] = [...detail.items]
    // By time, not by string: the API sends a varying number of fraction digits.
    .sort((a, b) => Date.parse(a.addedAt) - Date.parse(b.addedAt))
    .flatMap((item) => {
      const quote = byId.get(item.quoteId);
      return quote
        ? [{ quoteId: quote.id, text: quote.text, author: quote.author, addedAt: item.addedAt }]
        : [];
    });
  return { id: detail.id, name: detail.name, quotes: rows, quoteCount: rows.length };
}
