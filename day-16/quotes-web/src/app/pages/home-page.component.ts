import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { asAppError } from '../http/app-error';
import { Quote } from '../quotes/quote';
import { QuoteCardComponent } from '../quotes/quote-card.component';
import { NOT_FOUND_MESSAGE } from '../quotes/quote-detail.component';
import { QuotePreviewModalComponent } from '../quotes/quote-preview-modal.component';
import { QuoteTransitionService } from '../quotes/quote-transition';
import { QuoteService } from '../quotes/quote.service';
import { ConfirmDialogComponent } from '../shared/confirm-dialog.component';
import { restoreFocus } from '../shared/focus-trap';
import { LoadStateComponent, LoadStatus } from '../shared/load-state.component';

export const DELETE_LOGIN_MESSAGE = 'Please log in to delete a quote.';
export const DELETE_FORBIDDEN_MESSAGE = 'You are not allowed to delete this quote.';
export const DELETED_MESSAGE = 'Quote deleted.';

export const PAGE_SIZES: readonly number[] = [10, 20, 50];
export const DEFAULT_PAGE_SIZE = 20;

/**
 * ?page= as a whole number, otherwise page 1. Zero and negative numbers are
 * passed on: the API validates page (page >= 1) and its ValidationProblemDetails
 * message is shown, so the server stays the one source of that rule.
 */
export function parsePage(value: string | undefined): number {
  return value !== undefined && /^-?\d{1,9}$/.test(value) ? Number(value) : 1;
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
  imports: [
    RouterLink,
    QuoteCardComponent,
    QuotePreviewModalComponent,
    ConfirmDialogComponent,
    LoadStateComponent,
  ],
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.css',
})
export class HomePageComponent {
  private readonly quoteService = inject(QuoteService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  readonly auth = inject(AuthService);
  private readonly transitions = inject(QuoteTransitionService);

  /** ?page= and ?size= from the URL. */
  readonly page = input<string>();
  readonly size = input<string>();

  readonly pageSizes = PAGE_SIZES;
  readonly request = computed<PageRequest>(
    () => ({ page: parsePage(this.page()), size: parseSize(this.size()) }),
    { equal: (a, b) => a.page === b.page && a.size === b.size },
  );

  /** Bumped to load the current page again (after a delete). */
  private readonly reloads = signal(0);
  private readonly load = computed(() => ({ request: this.request(), reload: this.reloads() }));

  readonly quotes = signal<Quote[]>([]);
  readonly search = signal('');
  readonly status = signal<'loading' | 'loaded' | 'error'>('loading');
  readonly errorMessage = signal('');

  /** The quote shown in the preview modal, and the card button that opened it. */
  readonly preview = signal<Quote | null>(null);
  readonly opener = signal<HTMLElement | null>(null);

  /** The quote waiting for delete confirmation, and the result of the last delete. */
  readonly pendingDelete = signal<Quote | null>(null);
  readonly deleting = signal(false);
  readonly actionError = signal<string | null>(null);
  readonly actionStatus = signal<string | null>(null);
  private deleteReturnFocus: HTMLElement | null = null;

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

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

  /** What the results area shows: loading, an error, an empty message, or the grid. */
  readonly viewStatus = computed<LoadStatus>(() => {
    const status = this.status();
    if (status !== 'loaded') return status;
    return this.filtered().length === 0 ? 'empty' : 'ready';
  });
  readonly emptyText = computed(() => {
    if (this.pastTheEnd()) return 'No more quotes.';
    if (this.quotes().length === 0) return 'No quotes yet.';
    return `No quotes on this page match "${this.search()}".`;
  });

  constructor() {
    // switchMap drops (and HttpClient cancels) the previous page's request as
    // soon as the URL asks for another page, so an old response can never
    // overwrite a newer one.
    toObservable(this.load)
      .pipe(
        switchMap(({ request }) => this.fetch(request)),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.apply(state));
  }

  /** Loads the current page again (Try again, and after a delete). */
  reload(): void {
    this.reloads.update((n) => n + 1);
  }

  goTo(page: number): void {
    this.clearActionMessages();
    this.navigate({ page, size: this.request().size });
  }

  /** A new page size starts again from page 1. */
  onSizeChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.clearActionMessages();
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

  /**
   * Shows Delete only on the signed-in user's own quotes. This is UX only:
   * the server checks ownership again and answers 403 otherwise.
   */
  canDelete(quote: Quote): boolean {
    const userId = this.auth.userId();
    return userId !== null && userId === quote.ownerId;
  }

  askDelete(quote: Quote, returnFocusTo: HTMLElement | null): void {
    this.clearActionMessages();
    this.deleteReturnFocus = returnFocusTo;
    this.pendingDelete.set(quote);
  }

  /** From the preview: close it, then confirm; focus later goes back to the card. */
  askDeleteFromPreview(quote: Quote): void {
    const card = this.opener();
    this.preview.set(null);
    this.askDelete(quote, card);
  }

  cancelDelete(): void {
    this.pendingDelete.set(null);
    this.focusAfterRender(this.deleteReturnFocus);
  }

  confirmDelete(): void {
    const quote = this.pendingDelete();
    if (quote === null || this.deleting()) {
      return;
    }
    this.deleting.set(true);
    this.quoteService
      .deleteQuote(quote.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.finishDelete({ status: DELETED_MESSAGE, error: null, reload: true }),
        error: (err: unknown) => this.finishDelete(this.deleteFailure(err)),
      });
  }

  private finishDelete(result: { status: string | null; error: string | null; reload: boolean }): void {
    this.deleting.set(false);
    this.pendingDelete.set(null);
    this.actionStatus.set(result.status);
    this.actionError.set(result.error);
    if (result.reload) {
      this.reload();
    }
    // After a reload the card is gone, so focus the heading instead.
    this.focusAfterRender(result.reload ? null : this.deleteReturnFocus);
  }

  private deleteFailure(err: unknown): { status: null; error: string; reload: boolean } {
    const error = asAppError(err);
    if (error === null) {
      console.error(err);
      return { status: null, error: 'Something went wrong while deleting the quote.', reload: false };
    }
    switch (error.kind) {
      case 'unauthorized':
        this.auth.logout(); // token missing, invalid or expired
        return { status: null, error: DELETE_LOGIN_MESSAGE, reload: false };
      case 'forbidden':
        return { status: null, error: DELETE_FORBIDDEN_MESSAGE, reload: false };
      case 'not-found':
        // Already gone (perhaps deleted in another tab): refresh the page.
        return { status: null, error: NOT_FOUND_MESSAGE, reload: true };
      default:
        return { status: null, error: error.message, reload: false };
    }
  }

  /** Waits for the DOM to update, then focuses `target`, or the heading if it is gone. */
  private focusAfterRender(target: HTMLElement | null): void {
    afterNextRender(
      () => {
        if (!restoreFocus(target)) {
          this.heading().nativeElement.focus();
        }
      },
      { injector: this.injector },
    );
  }

  private clearActionMessages(): void {
    this.actionError.set(null);
    this.actionStatus.set(null);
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
          // e.g. ?page=0 -> the server's "page must be 1 or greater." from ValidationProblemDetails.
          message: asAppError(err)?.message ?? 'Something went wrong while loading quotes.',
        }),
      ),
      // A page already loaded renders at once (Back from a quote, so the view
      // transition finds its card); the request above still refreshes it.
      startWith<PageState>(this.initialState(page, size)),
    );
  }

  private initialState(page: number, size: number): PageState {
    const cached = this.quoteService.cachedPage(page, size);
    return cached ? { kind: 'loaded', quotes: cached } : { kind: 'loading' };
  }

  /** Before following a card's link: give that card the shared view-transition-name. */
  markForTransition(quote: Quote): void {
    this.transitions.mark(quote.id);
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
