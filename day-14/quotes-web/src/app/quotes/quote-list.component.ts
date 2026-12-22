import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { LoginFormComponent } from '../auth/login-form.component';
import { describeApiError } from './api-error';
import { Quote } from './quote';
import { QuoteCreateReactiveComponent } from './quote-create-reactive.component';
import { QuoteCreateComponent } from './quote-create.component';
import { QuoteDetailComponent } from './quote-detail.component';
import { QuoteService } from './quote.service';

@Component({
  selector: 'app-quote-list',
  imports: [
    DatePipe,
    QuoteDetailComponent,
    LoginFormComponent,
    QuoteCreateComponent,
    QuoteCreateReactiveComponent,
  ],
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
  readonly selectedId = signal<number | null>(null);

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

  select(id: number): void {
    this.selectedId.set(id);
  }

  /** A quote the user just created goes to the top of the list. */
  onCreated(quote: Quote): void {
    this.quotes.update((quotes) => [quote, ...quotes.filter((q) => q.id !== quote.id)]);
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
          this.errorMessage.set(describeApiError(err));
          this.status.set('error');
        },
      });
  }
}
