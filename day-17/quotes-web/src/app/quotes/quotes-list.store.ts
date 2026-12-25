import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, catchError, finalize, map, of, switchMap } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { AppError, NOT_FOUND_MESSAGE, asAppError } from '../http/app-error';
import { Quote } from './quote';
import { QuoteService } from './quote.service';

export const DELETE_LOGIN_MESSAGE = 'Please log in to delete a quote.';
export const DELETE_FORBIDDEN_MESSAGE = 'You are not allowed to delete this quote.';
export const DELETED_MESSAGE = 'Quote deleted.';
export const LOAD_FAILED_MESSAGE = 'Something went wrong while loading quotes.';
export const DELETE_FAILED_MESSAGE = 'Something went wrong while deleting the quote.';

export type ListStatus = 'idle' | 'loading' | 'loaded' | 'error';

export type DeleteOutcome = 'deleted' | 'not-found' | 'unauthorized' | 'forbidden' | 'failed';

/** What happened to the last delete that finished. `ok` is true only for 'deleted'. */
export interface DeleteResult {
  readonly id: number;
  readonly outcome: DeleteOutcome;
  readonly ok: boolean;
  readonly message: string;
}

interface PageRequest {
  readonly page: number;
  readonly size: number;
}

type LoadResult = { ok: true; items: Quote[] } | { ok: false; error: AppError };

/**
 * State of the Home quotes list: the page being shown, its quotes, loading and
 * error state, search, and deletes. Signals only.
 *
 * Provided by HomePageComponent (not root), so each visit starts clean
 * (search empty, no old delete message) and every subscription ends with the
 * page. The server data cache is NOT here: it lives in QuoteService (see
 * there); this store only holds what this screen is showing.
 *
 * Writable state is in #private fields; the public surface is readonly
 * signals (asReadonly / computed) and the action methods.
 */
@Injectable()
export class QuotesListStore {
  readonly #quotes = inject(QuoteService);
  readonly #auth = inject(AuthService);
  readonly #destroyRef = inject(DestroyRef);

  // ---- state (writable, private) ----
  readonly #page = signal(1);
  readonly #size = signal(0);
  readonly #items = signal<readonly Quote[]>([]);
  readonly #status = signal<ListStatus>('idle');
  readonly #error = signal<AppError | null>(null);
  readonly #search = signal('');
  readonly #pendingDeleteIds = signal<ReadonlySet<number>>(new Set());
  readonly #lastDeleteResult = signal<DeleteResult | null>(null);

  // ---- public, readonly ----
  readonly page = this.#page.asReadonly();
  readonly size = this.#size.asReadonly();
  readonly items = this.#items.asReadonly();
  readonly status = this.#status.asReadonly();
  readonly error = this.#error.asReadonly();
  readonly search = this.#search.asReadonly();
  readonly pendingDeleteIds = this.#pendingDeleteIds.asReadonly();
  readonly lastDeleteResult = this.#lastDeleteResult.asReadonly();

  /** Client-side search over the quotes on the current page only. */
  readonly filtered = computed(() => {
    const term = this.#search().trim().toLowerCase();
    const all = this.#items();
    if (!term) return all;
    return all.filter(
      (q) => q.author.toLowerCase().includes(term) || q.text.toLowerCase().includes(term),
    );
  });

  /** The page loaded and has no quotes at all (before search). */
  readonly isEmpty = computed(() => this.#status() === 'loaded' && this.#items().length === 0);

  /** The API returns no total, so there is a next page only when this page came back full. */
  readonly hasNext = computed(
    () => this.#status() === 'loaded' && this.#items().length === this.#size(),
  );
  readonly hasPrev = computed(() => this.#page() > 1);

  /** An empty page after page 1: we went past the end. */
  readonly pastTheEnd = computed(() => this.isEmpty() && this.#page() > 1);

  /** Every load goes through here; switchMap keeps only the newest (rule a). */
  readonly #loads = new Subject<PageRequest>();

  constructor() {
    this.#loads
      .pipe(
        // (a) A newer load always wins: switchMap unsubscribes from the older
        // request (HttpClient cancels it), so its response can never be applied.
        switchMap((request) => this.#fetch(request)),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this.#apply(result));
  }

  // ---- actions ----

  /**
   * Shows page/size. A page the cache already holds renders at once (Back from
   * a quote, so the view transition finds its card); asking again for the page
   * already on screen keeps it visible while it refreshes. Either way the API
   * is asked, and only the newest answer is applied.
   */
  load(page: number, size: number): void {
    const refresh = page === this.#page() && size === this.#size() && this.#status() === 'loaded';
    this.#page.set(page);
    this.#size.set(size);
    if (!refresh) {
      const cached = this.#quotes.cachedPage(page, size);
      this.#items.set(cached ?? []);
      this.#status.set(cached ? 'loaded' : 'loading');
      this.#error.set(null);
    }
    this.#loads.next({ page, size });
  }

  /** Loads the current page again (Try again, and after a delete). */
  reload(): void {
    this.load(this.#page(), this.#size());
  }

  setSearch(text: string): void {
    this.#search.set(text);
  }

  isDeleting(id: number): boolean {
    return this.#pendingDeleteIds().has(id);
  }

  /** Clears the last delete's message (the page does this on navigation). */
  dismissDeleteResult(): void {
    this.#lastDeleteResult.set(null);
  }

  /**
   * DELETE /api/quotes/{id}. Resolves with the result once the server answered,
   * or with null at once when this id is already being deleted (rule c).
   */
  deleteQuote(id: number): Promise<DeleteResult | null> {
    // (c) One DELETE per id at a time; other ids run in parallel.
    if (this.#pendingDeleteIds().has(id)) {
      return Promise.resolve(null);
    }
    this.#setPending(id, true);
    return new Promise((resolve) => {
      this.#quotes
        .deleteQuote(id)
        .pipe(
          map(() => this.#deleted(id)),
          catchError((err: unknown) => of(this.#deleteFailed(id, err))),
          finalize(() => this.#setPending(id, false)),
          // As before the store existed: leaving the page cancels the request.
          takeUntilDestroyed(this.#destroyRef),
        )
        .subscribe((result) => {
          this.#lastDeleteResult.set(result);
          resolve(result);
        });
    });
  }

  // ---- internals ----

  #fetch({ page, size }: PageRequest): Observable<LoadResult> {
    return this.#quotes.getQuotes(page, size).pipe(
      map((items): LoadResult => ({ ok: true, items })),
      catchError((err: unknown) =>
        // e.g. ?page=0 -> the server's "page must be 1 or greater." (ValidationProblemDetails).
        of<LoadResult>({
          ok: false,
          error:
            asAppError(err) ??
            new AppError({ kind: 'server', status: 0, message: LOAD_FAILED_MESSAGE }),
        }),
      ),
    );
  }

  #apply(result: LoadResult): void {
    if (result.ok) {
      this.#items.set(result.items);
      this.#status.set('loaded');
      this.#error.set(null);
    } else {
      this.#items.set([]);
      this.#status.set('error');
      this.#error.set(result.error);
    }
  }

  /**
   * (b) and (d): take the quote off the screen now, then reload. The reload is
   * a newer load, so switchMap drops any page request that was already in
   * flight (and could still contain this quote) before it can be applied.
   */
  #removeAndReload(id: number): void {
    this.#items.update((items) => items.filter((q) => q.id !== id));
    this.reload();
  }

  #deleted(id: number): DeleteResult {
    this.#removeAndReload(id);
    return { id, outcome: 'deleted', ok: true, message: DELETED_MESSAGE };
  }

  #deleteFailed(id: number, err: unknown): DeleteResult {
    const error = asAppError(err);
    if (error === null) {
      console.error(err);
      return { id, outcome: 'failed', ok: false, message: DELETE_FAILED_MESSAGE };
    }
    switch (error.kind) {
      case 'not-found':
        // (d) Already gone (soft-deleted, perhaps in another tab): same as a delete.
        this.#removeAndReload(id);
        return { id, outcome: 'not-found', ok: false, message: NOT_FOUND_MESSAGE };
      case 'unauthorized':
        // (d) Token missing, invalid or expired: keep the quote, log out.
        void this.#auth.logout();
        return { id, outcome: 'unauthorized', ok: false, message: DELETE_LOGIN_MESSAGE };
      case 'forbidden':
        // (d) Not the owner (the server checks again): keep the quote.
        return { id, outcome: 'forbidden', ok: false, message: DELETE_FORBIDDEN_MESSAGE };
      default:
        return { id, outcome: 'failed', ok: false, message: error.message };
    }
  }

  #setPending(id: number, pending: boolean): void {
    this.#pendingDeleteIds.update((ids) => {
      const next = new Set(ids);
      if (pending) next.add(id);
      else next.delete(id);
      return next;
    });
  }
}
