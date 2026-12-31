import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { AddToCollectionComponent } from '../collections/add-to-collection.component';
import { HomeBackdropIllustrationComponent } from '../illustrations/home-backdrop.illustration';
import { Quote } from '../quotes/quote';
import { QuoteCardComponent } from '../quotes/quote-card.component';
import { QuotePreviewModalComponent } from '../quotes/quote-preview-modal.component';
import { QuoteTransitionService } from '../quotes/quote-transition';
import { QuotesListStore } from '../quotes/quotes-list.store';
import { ConfirmDialogComponent } from '../shared/confirm-dialog.component';
import { restoreFocus } from '../shared/focus-trap';
import { LoadStateComponent, LoadStatus } from '../shared/load-state.component';

// The delete messages moved to the store with the delete rules; re-exported for existing imports.
export {
  DELETED_MESSAGE,
  DELETE_FORBIDDEN_MESSAGE,
  DELETE_LOGIN_MESSAGE,
} from '../quotes/quotes-list.store';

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

/**
 * Home: a view over QuotesListStore. The page owns only what is about this
 * screen and the URL: ?page/?size -> store.load(), the preview modal, the
 * delete confirmation dialog and focus. List state and its rules live in the store.
 */
@Component({
  selector: 'app-home-page',
  imports: [
    RouterLink,
    QuoteCardComponent,
    QuotePreviewModalComponent,
    ConfirmDialogComponent,
    LoadStateComponent,
    AddToCollectionComponent,
    HomeBackdropIllustrationComponent,
  ],
  providers: [QuotesListStore],
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.css',
})
export class HomePageComponent {
  readonly store = inject(QuotesListStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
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

  /** The quote shown in the preview modal, and the card button that opened it. */
  readonly preview = signal<Quote | null>(null);
  readonly opener = signal<HTMLElement | null>(null);

  /** The quote waiting for delete confirmation (the dialog), and where focus returns. */
  readonly pendingDelete = signal<Quote | null>(null);
  private deleteReturnFocus: HTMLElement | null = null;
  readonly deleting = computed(() => {
    const quote = this.pendingDelete();
    return quote !== null && this.store.pendingDeleteIds().has(quote.id);
  });

  /** The last delete's message: status for success, alert for a failure. */
  readonly actionStatus = computed(() => {
    const result = this.store.lastDeleteResult();
    return result?.ok ? result.message : null;
  });
  readonly actionError = computed(() => {
    const result = this.store.lastDeleteResult();
    return result && !result.ok ? result.message : null;
  });

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  /** What the results area shows: loading, an error, an empty message, or the grid. */
  readonly viewStatus = computed<LoadStatus>(() => {
    const status = this.store.status();
    if (status === 'idle' || status === 'loading') return 'loading';
    if (status === 'error') return 'error';
    return this.store.filtered().length === 0 ? 'empty' : 'ready';
  });
  readonly errorMessage = computed(() => this.store.error()?.message ?? '');
  readonly emptyText = computed(() => {
    if (this.store.pastTheEnd()) return 'No more quotes.';
    if (this.store.isEmpty()) return 'No quotes yet.';
    return `No quotes on this page match "${this.store.search()}".`;
  });

  constructor() {
    // URL -> store: every new ?page/?size is a load. The store makes sure only
    // the newest load is applied.
    effect(() => {
      const { page, size } = this.request();
      untracked(() => this.store.load(page, size));
    });
  }

  goTo(page: number): void {
    this.store.dismissDeleteResult();
    this.navigate({ page, size: this.request().size });
  }

  /** A new page size starts again from page 1. */
  onSizeChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.store.dismissDeleteResult();
      this.navigate({ page: 1, size: parseSize(event.target.value) });
    }
  }

  onSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.store.setSearch(event.target.value);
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
    this.store.dismissDeleteResult();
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

  async confirmDelete(): Promise<void> {
    const quote = this.pendingDelete();
    if (quote === null) {
      return;
    }
    const result = await this.store.deleteQuote(quote.id);
    if (result === null || this.pendingDelete()?.id !== quote.id) {
      return; // already being deleted, or the dialog moved on
    }
    this.pendingDelete.set(null);
    // A removed card is gone, so focus the heading instead.
    const removed = result.outcome === 'deleted' || result.outcome === 'not-found';
    this.focusAfterRender(removed ? null : this.deleteReturnFocus);
  }

  /** Before following a card's link: give that card the shared view-transition-name. */
  markForTransition(quote: Quote): void {
    this.transitions.mark(quote.id);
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

  private navigate(request: PageRequest): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: request });
  }
}
