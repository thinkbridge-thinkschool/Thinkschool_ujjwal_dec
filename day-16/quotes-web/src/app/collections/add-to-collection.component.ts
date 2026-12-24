import { Component, computed, inject, input, signal } from '@angular/core';
import { Subscription } from 'rxjs';

import { asAppError } from '../http/app-error';
import { Quote } from '../quotes/quote';
import { CollectionSummary, addItemMessage, collectionMessage } from './collection';
import { CollectionsService } from './collections.service';

export const PICKER_FAILED_MESSAGE = 'Something went wrong while loading your collections.';
export const ADD_FAILED_MESSAGE = 'Something went wrong while adding the quote.';
export const NO_COLLECTIONS_MESSAGE =
  'You have no collections yet. Create one on the Collections page.';

/**
 * "Add to collection" for one quote (card actions and the preview modal; the
 * caller shows it only when logged in). Opening it loads my collections
 * (GET /api/collections); picking one checks whether the quote is already in
 * it (GET /api/collections/{id}); Add sends POST /api/collections/{id}/items.
 * The server's duplicate rule still decides (another tab may have added it).
 */
@Component({
  selector: 'app-add-to-collection',
  template: `
    @if (!open()) {
      <button
        type="button"
        class="add"
        [class.on-dark]="onDark()"
        [attr.aria-label]="'Add quote by ' + quote().author + ' to a collection'"
        (click)="show()"
      >
        Add to collection
      </button>
    } @else {
      <form class="picker" [class.on-dark]="onDark()" (submit)="add($event)">
        <label>
          <span class="visually-hidden">Collection for the quote by {{ quote().author }}</span>
          <select
            [disabled]="collections() === null || collections()?.length === 0"
            (change)="pick($event)"
          >
            @if (collections() === null) {
              <option>Loading…</option>
            } @else {
              <option value="" [selected]="selectedId() === null">Choose a collection</option>
              @for (c of collections(); track c.id) {
                <option [value]="c.id" [selected]="selectedId() === c.id">{{ c.name }}</option>
              }
            }
          </select>
        </label>
        <button type="submit" [disabled]="!canAdd()">{{ adding() ? 'Adding…' : 'Add' }}</button>
        <button type="button" class="cancel" (click)="hide()">Cancel</button>
      </form>
    }
    @if (error(); as message) {
      <p class="action-error" role="alert">{{ message }}</p>
    }
    <p class="note" role="status">{{ status() }}</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .add,
    .cancel {
      padding: 4px var(--space-3);
      font: inherit;
      font-size: var(--text-xs);
      font-weight: 500;
      color: var(--accent);
      background: transparent;
      border: 1px solid var(--hairline-strong);
      border-radius: var(--radius-pill);
      cursor: pointer;
    }

    .add:hover,
    .cancel:hover {
      border-color: var(--accent);
    }

    .picker {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }

    select {
      max-width: 12rem;
      padding: 4px 8px;
      font-size: var(--text-xs);
    }

    button[type='submit'] {
      padding: 4px 14px;
      font-size: var(--text-xs);
    }

    .on-dark .cancel,
    .add.on-dark {
      color: inherit;
    }

    .action-error,
    .note {
      margin: 0;
      font-size: var(--text-xs);
    }

    .note {
      color: var(--success);
    }

    .note:empty {
      display: none;
    }
  `,
})
export class AddToCollectionComponent {
  private readonly service = inject(CollectionsService);

  readonly quote = input.required<Quote>();
  /** Lighter colours, for the dark preview modal. */
  readonly onDark = input(false);

  readonly open = signal(false);
  /** null while loading. */
  readonly collections = signal<CollectionSummary[] | null>(null);
  readonly selectedId = signal<number | null>(null);
  /** Whether the selected collection already holds this quote (null: not known yet). */
  readonly alreadyIn = signal<boolean | null>(null);
  readonly adding = signal(false);
  readonly error = signal<string | null>(null);
  readonly status = signal('');

  readonly selected = computed(
    () => this.collections()?.find((c) => c.id === this.selectedId()) ?? null,
  );
  readonly canAdd = computed(
    () => this.selected() !== null && this.alreadyIn() === false && !this.adding(),
  );

  private check: Subscription | null = null;

  show(): void {
    this.open.set(true);
    this.error.set(null);
    this.status.set('');
    this.collections.set(null);
    this.selectedId.set(null);
    this.alreadyIn.set(null);
    this.service.list().subscribe({
      next: (list) => {
        this.collections.set(list);
        if (list.length === 0) this.status.set(NO_COLLECTIONS_MESSAGE);
      },
      error: (err: unknown) => {
        this.collections.set([]);
        const error = asAppError(err);
        this.error.set(error ? collectionMessage(error) : PICKER_FAILED_MESSAGE);
      },
    });
  }

  hide(): void {
    this.check?.unsubscribe();
    this.open.set(false);
  }

  pick(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const id = Number(event.target.value) || null;
    this.selectedId.set(id);
    this.error.set(null);
    this.status.set('');
    this.alreadyIn.set(null);
    this.check?.unsubscribe();
    if (id === null) return;

    const name = this.selected()?.name ?? '';
    this.check = this.service.get(id).subscribe({
      next: (detail) => {
        const inIt = detail.items.some((i) => i.quoteId === this.quote().id);
        this.alreadyIn.set(inIt);
        if (inIt) this.status.set(`Already in “${name}”.`);
      },
      // Could not check: let the server decide on Add.
      error: () => this.alreadyIn.set(false),
    });
  }

  add(event: Event): void {
    event.preventDefault();
    const target = this.selected();
    if (target === null || !this.canAdd()) return;
    this.adding.set(true);
    this.error.set(null);
    this.status.set('');
    this.service.addItem(target.id, this.quote().id).subscribe({
      next: () => {
        this.adding.set(false);
        this.open.set(false);
        this.status.set(`Added to “${target.name}”.`);
      },
      error: (err: unknown) => {
        this.adding.set(false);
        const error = asAppError(err);
        this.error.set(error ? addItemMessage(error, target.name) : ADD_FAILED_MESSAGE);
        if (error?.fieldError('quoteId')?.match(/already in this collection/i)) {
          this.alreadyIn.set(true);
        }
      },
    });
  }
}
