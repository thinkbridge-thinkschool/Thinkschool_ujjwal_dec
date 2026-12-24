import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { asUtc } from '../quotes/quote.service';

/** GET /api/authors/stats (AuthorEndpoints.cs AuthorStats), one row per author, A-Z. */
export interface AuthorStats {
  author: string;
  quoteCount: number;
  latestQuote: string;
  /** createdAt of that quote: UTC, sent without a timezone like Quote.createdAt. */
  latestAt: string;
}

@Injectable({ providedIn: 'root' })
export class AuthorStatsService {
  private readonly http = inject(HttpClient);

  /** Anonymous. Counts live quotes only (the API's soft-delete filter). */
  getStats(): Observable<AuthorStats[]> {
    return this.http
      .get<AuthorStats[]>('/api/authors/stats')
      .pipe(map((rows) => rows.map((r) => ({ ...r, latestAt: asUtc(r.latestAt) }))));
  }
}
