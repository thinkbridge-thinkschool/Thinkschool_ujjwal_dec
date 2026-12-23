import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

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

  getQuotes(page: number, size: number): Observable<Quote[]> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http
      .get<Quote[]>('/api/quotes', { params })
      .pipe(map((quotes) => quotes.map(withUtcCreatedAt)));
  }

  getQuote(id: number): Observable<Quote> {
    return this.http.get<Quote>(`/api/quotes/${id}`).pipe(map(withUtcCreatedAt));
  }

  /** POST /api/quotes with exactly { author, text }; the server sets id, ownerId and createdAt. */
  createQuote(quote: NewQuote): Observable<Quote> {
    const body: NewQuote = { author: quote.author, text: quote.text };
    return this.http.post<Quote>('/api/quotes', body).pipe(map(withUtcCreatedAt));
  }

  /** GET /api/quotes/count: how many live (not soft-deleted) quotes there are. Anonymous. */
  getQuoteCount(): Observable<number> {
    return this.http.get<{ count: number }>('/api/quotes/count').pipe(map((r) => r.count));
  }

  /** DELETE /api/quotes/{id}: soft delete, owner only (checked by the server). 204 on success. */
  deleteQuote(id: number): Observable<void> {
    return this.http.delete<void>(`/api/quotes/${id}`);
  }
}
