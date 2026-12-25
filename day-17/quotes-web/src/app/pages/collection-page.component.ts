import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import {
  COLLECTION_SOURCES,
  CollectionQuote,
  CollectionSource,
  CollectionView,
  collectionMessage,
  parseCollectionId,
} from '../collections/collection';
import { CollectionsService } from '../collections/collections.service';
import { asAppError } from '../http/app-error';
import { LoadStateComponent, LoadStatus } from '../shared/load-state.component';

export const COLLECTION_FAILED_MESSAGE = 'Something went wrong while loading the collection.';
export const REMOVE_FAILED_MESSAGE = 'Something went wrong while removing the quote.';
export const REMOVED_MESSAGE = 'Removed from the collection.';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'loaded'; view: CollectionView }
  | { kind: 'error'; message: string };

interface ViewRequest {
  id: number | null;
  source: CollectionSource;
  reload: number;
}

/**
 * /collections/:id (logged in only): one of my collections. A small
 * "Data source" switch reads the same screen from the EF read model, the
 * Dapper read model, or the aggregate + full quotes, to show they agree.
 */
@Component({
  selector: 'app-collection-page',
  imports: [DatePipe, RouterLink, LoadStateComponent],
  template: `
    <section class="page narrow">
      <p class="back"><a routerLink="/collections">← My collections</a></p>

      @if (collectionId() === null) {
        <app-load-state status="error" [errorText]="invalidIdMessage()" />
      } @else {
        <header class="hero">
          <p class="eyebrow">Collection</p>
          <h2>{{ view()?.name ?? 'Collection ' + collectionId() }}</h2>
          @if (view(); as v) {
            <p class="subtitle">{{ v.quoteCount }} {{ v.quoteCount === 1 ? 'quote' : 'quotes' }}</p>
          }
        </header>

        <fieldset class="source">
          <legend>Data source</legend>
          @for (option of sources; track option.value) {
            <label [title]="option.endpoint">
              <input
                type="radio"
                name="source"
                [value]="option.value"
                [checked]="source() === option.value"
                (change)="source.set(option.value)"
              />
              {{ option.label }}
            </label>
          }
          <span class="endpoint">{{ endpoint() }}</span>
        </fieldset>

        @if (actionError(); as message) {
          <p class="action-error" role="alert">{{ message }}</p>
        }
        <p class="status" role="status">{{ actionStatus() }}</p>

        <div [attr.aria-busy]="viewStatus() === 'loading' ? 'true' : null">
          <app-load-state
            [status]="viewStatus()"
            loadingText="Loading the collection…"
            [errorText]="errorMessage()"
            emptyText="No quotes in this collection yet. Use “Add to collection” on a quote."
            [retryable]="true"
            (retry)="reload()"
          />
          @if (viewStatus() === 'ready') {
            <ul class="quotes" aria-label="Quotes in this collection">
              @for (q of quotes(); track q.quoteId) {
                <li>
                  <blockquote>{{ q.text }}</blockquote>
                  <p class="meta">
                    <span class="author">{{ q.author }}</span>
                    <span>
                      added
                      <time [attr.datetime]="q.addedAt">{{ q.addedAt | date: 'mediumDate' }}</time>
                    </span>
                  </p>
                  <div class="item-actions">
                    <a class="open-page" [routerLink]="['/quotes', q.quoteId]">Open</a>
                    <button
                      type="button"
                      class="remove"
                      [disabled]="removing().has(q.quoteId)"
                      [attr.aria-label]="'Remove quote by ' + q.author + ' from this collection'"
                      (click)="remove(q)"
                    >
                      {{ removing().has(q.quoteId) ? 'Removing…' : 'Remove' }}
                    </button>
                  </div>
                </li>
              }
            </ul>
          }
        </div>
      }
    </section>
  `,
  styleUrls: ['./collections-page.component.css', './collection-page.component.css'],
})
export class CollectionPageComponent {
  private readonly service = inject(CollectionsService);

  /** The :id route param. */
  readonly id = input.required<string>();
  readonly collectionId = computed(() => parseCollectionId(this.id()));
  readonly invalidIdMessage = computed(() => `"${this.id()}" is not a valid collection id.`);

  readonly sources = COLLECTION_SOURCES;
  readonly source = signal<CollectionSource>('ef');
  readonly endpoint = computed(
    () => COLLECTION_SOURCES.find((s) => s.value === this.source())?.endpoint ?? '',
  );

  private readonly reloads = signal(0);
  /** Quotes removed on screen, hidden until the next load answers. */
  private readonly removed = signal<ReadonlySet<number>>(new Set());
  readonly removing = signal<ReadonlySet<number>>(new Set());
  readonly actionError = signal<string | null>(null);
  readonly actionStatus = signal('');

  private readonly request = computed<ViewRequest>(() => ({
    id: this.collectionId(),
    source: this.source(),
    reload: this.reloads(),
  }));

  // switchMap: switching the source (or a reload) cancels the older request.
  private readonly state = toSignal(
    toObservable(this.request).pipe(switchMap((request) => this.load(request))),
    { initialValue: { kind: 'loading' } as ViewState },
  );

  readonly view = computed(() => {
    const state = this.state();
    return state.kind === 'loaded' ? state.view : null;
  });
  readonly quotes = computed(() => {
    const removed = this.removed();
    return (this.view()?.quotes ?? []).filter((q) => !removed.has(q.quoteId));
  });
  readonly errorMessage = computed(() => {
    const state = this.state();
    return state.kind === 'error' ? state.message : '';
  });
  readonly viewStatus = computed<LoadStatus>(() => {
    const state = this.state();
    if (state.kind !== 'loaded') return state.kind;
    return this.quotes().length === 0 ? 'empty' : 'ready';
  });

  reload(): void {
    this.reloads.update((n) => n + 1);
  }

  /** DELETE /{id}/items/{quoteId}; a 404 (already removed) is treated as removed. */
  remove(quote: CollectionQuote): void {
    const id = this.collectionId();
    if (id === null || this.removing().has(quote.quoteId)) {
      return;
    }
    this.actionError.set(null);
    this.actionStatus.set('');
    this.setIn(this.removing, quote.quoteId, true);
    this.service.removeItem(id, quote.quoteId).subscribe({
      next: () => this.removedOk(quote.quoteId, REMOVED_MESSAGE),
      error: (err: unknown) => {
        const error = asAppError(err);
        if (error?.kind === 'not-found') {
          // The quote was not in it any more, or the collection is gone: reload shows which.
          this.removedOk(quote.quoteId, '');
          return;
        }
        this.setIn(this.removing, quote.quoteId, false);
        this.actionError.set(error ? collectionMessage(error) : REMOVE_FAILED_MESSAGE);
      },
    });
  }

  private removedOk(quoteId: number, message: string): void {
    this.setIn(this.removing, quoteId, false);
    this.setIn(this.removed, quoteId, true);
    this.actionStatus.set(message);
    this.reload();
  }

  private setIn(target: typeof this.removing, value: number, present: boolean): void {
    target.update((set) => {
      const next = new Set(set);
      if (present) next.add(value);
      else next.delete(value);
      return next;
    });
  }

  /** Which id + source is on screen, so a reload of it keeps it visible while it refreshes. */
  private shown: string | null = null;

  private load({ id, source }: ViewRequest): Observable<ViewState> {
    if (id === null) {
      return of<ViewState>({ kind: 'error', message: this.invalidIdMessage() });
    }
    const key = `${id}:${source}`;
    const refresh = this.shown === key;
    const request = this.service.view(id, source).pipe(
      map((view): ViewState => {
        this.shown = key;
        this.removed.set(new Set()); // the server's answer is the truth again
        return { kind: 'loaded', view };
      }),
      catchError((err: unknown) => {
        this.shown = null;
        const error = asAppError(err);
        return of<ViewState>({
          kind: 'error',
          message: error ? collectionMessage(error) : COLLECTION_FAILED_MESSAGE,
        });
      }),
    );
    // A reload of what is on screen (after Remove) keeps it visible; anything else shows loading.
    return refresh ? request : request.pipe(startWith<ViewState>({ kind: 'loading' }));
  }
}
