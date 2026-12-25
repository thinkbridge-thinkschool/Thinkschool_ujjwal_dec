import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, tap } from 'rxjs';

import { injectApiUrl } from '../http/api-url';
import { asAppError } from '../http/app-error';
import { NewQuote, Quote } from './quote';

/** Matches a trailing UTC designator or numeric offset: Z, +05:30, -0800. */
const HAS_TIMEZONE = /(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The API stores createdAt in UTC but serialises it without a timezone,
 * which browsers would otherwise read as local time.
 */
export function asUtc(timestamp: string): string {
  return HAS_TIMEZONE.test(timestamp) ? timestamp : `${timestamp}Z`;
}

function withUtcCreatedAt(quote: Quote): Quote {
  return { ...quote, createdAt: asUtc(quote.createdAt) };
}

@Injectable({ providedIn: 'root' })
export class QuoteService {
  private readonly http = inject(HttpClient);
  private readonly api = injectApiUrl();

  /**
   * In-memory copies of what the API last returned, so a page can render at
   * once (and the list <-> detail view transition has both ends in the DOM)
   * while the request below refreshes it. Never used instead of a request.
   */
  private readonly quotesById = new Map<number, Quote>();
  private readonly pages = new Map<string, Quote[]>();

  /** The last list the API returned for this page and size, if any. */
  cachedPage(page: number, size: number): Quote[] | undefined {
    return this.pages.get(`${page}:${size}`);
  }

  /** The last copy of this quote seen in a list or detail response, if any. */
  cachedQuote(id: number): Quote | undefined {
    return this.quotesById.get(id);
  }

  private rememberPage(page: number, size: number, quotes: Quote[]): void {
    this.pages.set(`${page}:${size}`, quotes);
    for (const quote of quotes) this.quotesById.set(quote.id, quote);
  }

  /** Pages shift after a create or delete, so cached pages are dropped. */
  private forgetPages(): void {
    this.pages.clear();
  }

  getQuotes(page: number, size: number): Observable<Quote[]> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http
      .get<Quote[]>(this.api('/api/quotes'), { params })
      .pipe(
        map((quotes) => quotes.map(withUtcCreatedAt)),
        tap((quotes) => this.rememberPage(page, size, quotes)),
      );
  }

  getQuote(id: number): Observable<Quote> {
    return this.http.get<Quote>(this.api(`/api/quotes/${id}`)).pipe(
      map(withUtcCreatedAt),
      tap({
        next: (quote) => this.quotesById.set(quote.id, quote),
        error: () => this.quotesById.delete(id),
      }),
    );
  }

  /** POST /api/quotes with exactly { author, text }; the server sets id, ownerId and createdAt. */
  createQuote(quote: NewQuote): Observable<Quote> {
    const body: NewQuote = { author: quote.author, text: quote.text };
    return this.http.post<Quote>(this.api('/api/quotes'), body).pipe(
      map(withUtcCreatedAt),
      tap(() => this.forgetPages()),
    );
  }

  /** GET /api/quotes/count: how many live (not soft-deleted) quotes there are. Anonymous. */
  getQuoteCount(): Observable<number> {
    return this.http.get<{ count: number }>(this.api('/api/quotes/count')).pipe(map((r) => r.count));
  }

  /**
   * DELETE /api/quotes/{id}: soft delete, owner only (checked by the server).
   * 204 on success; 404 when it is already gone (e.g. deleted in another tab).
   * Either way the quote no longer exists, so it leaves the cache. On any
   * other error (401, 403, network...) it still exists: the cache is kept.
   */
  deleteQuote(id: number): Observable<void> {
    return this.http.delete<void>(this.api(`/api/quotes/${id}`)).pipe(
      tap({
        next: () => this.forgetQuote(id),
        error: (err: unknown) => {
          if (asAppError(err)?.kind === 'not-found') this.forgetQuote(id);
        },
      }),
    );
  }

  /** The quote is gone on the server: drop it, and every page (they shift). */
  private forgetQuote(id: number): void {
    this.quotesById.delete(id);
    this.forgetPages();
  }
}
