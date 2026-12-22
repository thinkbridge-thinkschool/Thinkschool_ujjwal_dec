import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import { LoadStateComponent, LoadStatus } from '../shared/load-state.component';
import { describeApiError } from './api-error';
import { Quote } from './quote';
import { QuoteService } from './quote.service';

export const NOT_FOUND_MESSAGE = 'This quote no longer exists.';

type DetailState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'loaded'; quote: Quote }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-quote-detail',
  imports: [DatePipe, LoadStateComponent],
  templateUrl: './quote-detail.component.html',
  styleUrl: './quote-detail.component.css',
})
export class QuoteDetailComponent {
  private readonly quoteService = inject(QuoteService);

  /** The selected quote's id, or null when nothing is selected. */
  readonly quoteId = input<number | null>(null);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly quote = signal<Quote | null>(null);

  readonly status = computed<LoadStatus>(() =>
    this.loading() ? 'loading' : this.error() !== null ? 'error' : 'ready',
  );

  constructor() {
    // switchMap unsubscribes from the previous id's request as soon as a new id
    // arrives (HttpClient cancels it), so a late response for an earlier
    // selection can never reach the signals below.
    toObservable(this.quoteId)
      .pipe(
        switchMap((id) => (id === null ? of<DetailState>({ kind: 'idle' }) : this.fetch(id))),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.apply(state));
  }

  private fetch(id: number): Observable<DetailState> {
    return this.quoteService.getQuote(id).pipe(
      map((quote): DetailState => ({ kind: 'loaded', quote })),
      catchError((err: unknown) => of<DetailState>({ kind: 'error', message: this.describe(err) })),
      startWith<DetailState>({ kind: 'loading' }),
    );
  }

  private apply(state: DetailState): void {
    this.loading.set(state.kind === 'loading');
    this.error.set(state.kind === 'error' ? state.message : null);
    this.quote.set(state.kind === 'loaded' ? state.quote : null);
  }

  private describe(err: unknown): string {
    if (!(err instanceof HttpErrorResponse)) {
      console.error(err);
      return 'Something went wrong while loading this quote.';
    }
    return err.status === 404 ? NOT_FOUND_MESSAGE : describeApiError(err);
  }
}
