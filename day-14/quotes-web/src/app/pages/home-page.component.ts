import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import { describeApiError } from '../quotes/api-error';
import { Quote } from '../quotes/quote';
import { QuoteCardComponent } from '../quotes/quote-card.component';
import { QuotePreviewModalComponent } from '../quotes/quote-preview-modal.component';
import { QuoteService } from '../quotes/quote.service';

export const PAGE_SIZES: readonly number[] = [10, 20, 50];
export const DEFAULT_PAGE_SIZE = 20;

/** ?page= must be a positive whole number, otherwise page 1. */
export function parsePage(value: string | undefined): number {
  return value !== undefined && /^[1-9]\d*$/.test(value) ? Number(value) : 1;
}

/** ?size= must be one of PAGE_SIZES, otherwise the default. */
export function parseSize(value: string | undefined): number {
  const size = Number(value);
  return PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE;
}

interface PageRequest {
  page: number;
  size: number;
}

type PageState =
  | { kind: 'loading' }
  | { kind: 'loaded'; quotes: Quote[] }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-home-page',
  imports: [QuoteCardComponent, QuotePreviewModalComponent],
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.css',
})
export class HomePageComponent {
  private readonly quoteService = inject(QuoteService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** ?page= and ?size= from the URL. */
  readonly page = input<string>();
  readonly size = input<string>();

  readonly pageSizes = PAGE_SIZES;
  readonly request = computed<PageRequest>(
    () => ({ page: parsePage(this.page()), size: parseSize(this.size()) }),
    { equal: (a, b) => a.page === b.page && a.size === b.size },
  );

  readonly quotes = signal<Quote[]>([]);
  readonly search = signal('');
  readonly status = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly errorMessage = signal('');

  /** The quote shown in the preview modal, and the card button that opened it. */
  readonly preview = signal<Quote | null>(null);
  readonly opener = signal<HTMLElement | null>(null);

  /** Client-side search over the quotes on the current page only. */
  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const all = this.quotes();
    if (!term) return all;
    return all.filter(
      (q) => q.author.toLowerCase().includes(term) || q.text.toLowerCase().includes(term),
    );
  });

  /**
   * The API returns no total, so there is a next page only when this page came
   * back full. An empty page after page 1 means we went past the end.
   */
  readonly hasNext = computed(
    () => this.status() === 'loaded' && this.quotes().length === this.request().size,
  );
  readonly pastTheEnd = computed(
    () => this.status() === 'loaded' && this.quotes().length === 0 && this.request().page > 1,
  );

  constructor() {
    // switchMap drops (and HttpClient cancels) the previous page's request as
    // soon as the URL asks for another page, so an old response can never
    // overwrite a newer one.
    toObservable(this.request)
      .pipe(
        switchMap((request) => this.fetch(request)),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.apply(state));
  }

  goTo(page: number): void {
    this.navigate({ page, size: this.request().size });
  }

  /** A new page size starts again from page 1. */
  onSizeChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.navigate({ page: 1, size: parseSize(event.target.value) });
    }
  }

  openPreview(quote: Quote, opener: HTMLElement): void {
    this.opener.set(opener);
    this.preview.set(quote);
  }

  closePreview(): void {
    this.preview.set(null);
  }

  private navigate(request: PageRequest): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: request });
  }

  private fetch({ page, size }: PageRequest): Observable<PageState> {
    return this.quoteService.getQuotes(page, size).pipe(
      map((quotes): PageState => ({ kind: 'loaded', quotes })),
      catchError((err: unknown) =>
        of<PageState>({
          kind: 'error',
          message:
            err instanceof HttpErrorResponse ? describeApiError(err) : 'Something went wrong while loading quotes.',
        }),
      ),
      startWith<PageState>({ kind: 'loading' }),
    );
  }

  private apply(state: PageState): void {
    this.status.set(state.kind);
    this.errorMessage.set(state.kind === 'error' ? state.message : '');
    this.quotes.set(state.kind === 'loaded' ? state.quotes : []);
  }

  onSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.search.set(event.target.value);
    }
  }
}
