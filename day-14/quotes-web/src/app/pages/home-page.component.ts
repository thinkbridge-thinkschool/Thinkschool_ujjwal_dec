import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { describeApiError } from '../quotes/api-error';
import { Quote } from '../quotes/quote';
import { QuoteCardComponent } from '../quotes/quote-card.component';
import { QuoteService } from '../quotes/quote.service';

@Component({
  selector: 'app-home-page',
  imports: [QuoteCardComponent],
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.css',
})
export class HomePageComponent {
  private readonly quoteService = inject(QuoteService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  readonly quotes = signal<Quote[]>([]);
  readonly search = signal('');
  readonly status = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly errorMessage = signal('');

  /** Client-side search over the quotes on the current page only. */
  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const all = this.quotes();
    if (!term) return all;
    return all.filter(
      (q) => q.author.toLowerCase().includes(term) || q.text.toLowerCase().includes(term),
    );
  });

  constructor() {
    this.quoteService
      .getQuotes(1, 50)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (quotes) => {
          this.quotes.set(quotes);
          this.status.set('loaded');
        },
        error: (err: HttpErrorResponse) => {
          this.errorMessage.set(describeApiError(err));
          this.status.set('error');
        },
      });
  }

  openQuote(quote: Quote): void {
    void this.router.navigate(['/quotes', quote.id]);
  }

  onSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.search.set(event.target.value);
    }
  }
}
