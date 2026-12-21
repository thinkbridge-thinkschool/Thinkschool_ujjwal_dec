import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { Quote } from './quote';
import { QuoteService } from './quote.service';

@Component({
  selector: 'app-quote-list',
  imports: [DatePipe],
  templateUrl: './quote-list.component.html',
  styleUrl: './quote-list.component.css',
})
export class QuoteListComponent {
  private readonly quoteService = inject(QuoteService);
  private readonly destroyRef = inject(DestroyRef);

  readonly quotes = signal<Quote[]>([]);
  readonly search = signal('');
  readonly status = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly errorMessage = signal('');

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const all = this.quotes();
    if (!term) return all;
    return all.filter(
      (q) => q.author.toLowerCase().includes(term) || q.text.toLowerCase().includes(term),
    );
  });

  readonly count = computed(() => this.filtered().length);

  constructor() {
    effect(() => {
      console.log(`[quotes] search="${this.search()}" count=${this.count()}`);
    });

    this.load(1, 50);
  }

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  private load(page: number, size: number): void {
    this.status.set('loading');
    this.quoteService
      .getQuotes(page, size)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (quotes) => {
          this.quotes.set(quotes);
          this.status.set('loaded');
        },
        error: (err: HttpErrorResponse) => {
          this.errorMessage.set(this.describeError(err));
          this.status.set('error');
        },
      });
  }

  private describeError(err: HttpErrorResponse): string {
    const problem =
      typeof err.error === 'object' && err.error !== null
        ? (err.error as { title?: string; detail?: string; errors?: Record<string, string[]> })
        : null;

    // Status 0 = browser could not connect. 502/503/504, or any 5xx without a
    // ProblemDetails title, is the dev proxy reporting that the API is down.
    const unreachable =
      err.status === 0 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504 ||
      (err.status >= 500 && !problem?.title);
    if (unreachable) {
      return 'Could not reach the API. Is it running on http://localhost:5143?';
    }

    const firstValidationError = Object.values(problem?.errors ?? {}).flat()[0];
    const reason = (firstValidationError ?? problem?.detail ?? problem?.title ?? err.statusText ?? '')
      .trim()
      .replace(/\.+$/, '');
    return `The API returned ${err.status}${reason ? `: ${reason}` : ''}.`;
  }
}
