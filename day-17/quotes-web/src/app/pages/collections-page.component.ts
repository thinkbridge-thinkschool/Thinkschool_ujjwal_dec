import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import { CollectionSummary, collectionMessage, nameError } from '../collections/collection';
import { CollectionsService } from '../collections/collections.service';
import { asAppError } from '../http/app-error';
import { CollectionStackIllustrationComponent } from '../illustrations/collection-stack.illustration';
import { EmptyCollectionsIllustrationComponent } from '../illustrations/empty-collections.illustration';
import { LoadStateComponent, LoadStatus } from '../shared/load-state.component';

export const COLLECTIONS_FAILED_MESSAGE = 'Something went wrong while loading your collections.';
export const CREATE_FAILED_MESSAGE = 'Something went wrong while creating the collection.';

type ListState =
  | { kind: 'loading' }
  | { kind: 'loaded'; collections: CollectionSummary[] }
  | { kind: 'error'; message: string };

/** /collections (logged in only): my collections, and a form to start a new one. */
@Component({
  selector: 'app-collections-page',
  imports: [
    RouterLink,
    LoadStateComponent,
    CollectionStackIllustrationComponent,
    EmptyCollectionsIllustrationComponent,
  ],
  template: `
    <section class="page narrow">
      <header class="hero">
        <p class="eyebrow">Collections</p>
        <h2>My collections</h2>
        <p class="subtitle">Group the quotes you want to keep together.</p>
      </header>

      <form class="new" novalidate (submit)="create($event)">
        <div class="field">
          <label for="collection-name">New collection</label>
          <div class="row">
            <input
              id="collection-name"
              name="name"
              autocomplete="off"
              placeholder="e.g. Stoics"
              [value]="name()"
              [attr.aria-invalid]="showNameError() ? 'true' : null"
              [attr.aria-describedby]="showNameError() ? 'collection-name-error' : null"
              (input)="onName($event)"
              (blur)="touched.set(true)"
            />
            <button type="submit" [disabled]="creating()">
              {{ creating() ? 'Creating…' : 'Create' }}
            </button>
          </div>
          @if (showNameError()) {
            <p id="collection-name-error" class="field-error">{{ nameMessage() }}</p>
          }
        </div>
        @if (createError(); as message) {
          <p class="form-error" role="alert">{{ message }}</p>
        }
        <p class="success" role="status">{{ createStatus() }}</p>
        <app-collection-stack-illustration class="new-art" />
      </form>

      <div [attr.aria-busy]="viewStatus() === 'loading' ? 'true' : null">
        @if (viewStatus() === 'empty') {
          <app-empty-collections-illustration />
        }
        <app-load-state
          [status]="viewStatus()"
          loadingText="Loading your collections…"
          [errorText]="errorMessage()"
          emptyText="No collections yet. Create your first one above."
          [retryable]="true"
          (retry)="reload()"
        />
        @if (viewStatus() === 'ready') {
          <ul class="list" aria-label="My collections">
            @for (c of collections(); track c.id) {
              <li>
                <a [routerLink]="['/collections', c.id]">{{ c.name }}</a>
                <span class="count"
                  >{{ c.quoteCount }} {{ c.quoteCount === 1 ? 'quote' : 'quotes' }}</span
                >
              </li>
            }
          </ul>
        }
      </div>
    </section>
  `,
  styleUrl: './collections-page.component.css',
})
export class CollectionsPageComponent {
  private readonly service = inject(CollectionsService);
  private readonly reloads = signal(0);
  /** Collections created on this visit, shown before the list reloads. */
  private readonly added = signal<CollectionSummary[]>([]);

  private readonly state = toSignal(toObservable(this.reloads).pipe(switchMap(() => this.load())), {
    initialValue: { kind: 'loading' } as ListState,
  });

  readonly name = signal('');
  readonly touched = signal(false);
  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);
  readonly createStatus = signal('');
  /** The server's own message for name (400), shown like a local one. */
  private readonly serverNameError = signal<string | null>(null);

  readonly nameMessage = computed(() => this.serverNameError() ?? nameError(this.name()));
  readonly showNameError = computed(() => this.touched() && this.nameMessage() !== null);

  readonly collections = computed(() => {
    const state = this.state();
    const loaded = state.kind === 'loaded' ? state.collections : [];
    const known = new Set(loaded.map((c) => c.id));
    return [...this.added().filter((c) => !known.has(c.id)), ...loaded];
  });
  readonly errorMessage = computed(() => {
    const state = this.state();
    return state.kind === 'error' ? state.message : '';
  });
  readonly viewStatus = computed<LoadStatus>(() => {
    const state = this.state();
    if (state.kind !== 'loaded') return state.kind;
    return this.collections().length === 0 ? 'empty' : 'ready';
  });

  reload(): void {
    this.reloads.update((n) => n + 1);
  }

  onName(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.name.set(event.target.value);
      this.serverNameError.set(null);
      this.createStatus.set('');
    }
  }

  create(event: Event): void {
    event.preventDefault();
    this.touched.set(true);
    this.createError.set(null);
    this.createStatus.set('');
    if (this.creating() || nameError(this.name()) !== null) {
      return;
    }
    this.creating.set(true);
    this.service.create(this.name()).subscribe({
      next: (created) => {
        this.creating.set(false);
        this.added.update((list) => [
          { id: created.id, name: created.name, quoteCount: created.items.length },
          ...list,
        ]);
        this.createStatus.set(`Created “${created.name}”.`);
        this.name.set('');
        this.touched.set(false);
      },
      error: (err: unknown) => {
        this.creating.set(false);
        const error = asAppError(err);
        const fieldMessage = error?.fieldError('name');
        if (fieldMessage !== undefined) {
          this.serverNameError.set(fieldMessage);
        } else {
          this.createError.set(error ? collectionMessage(error) : CREATE_FAILED_MESSAGE);
        }
      },
    });
  }

  private load(): Observable<ListState> {
    return this.service.list().pipe(
      map((collections): ListState => ({ kind: 'loaded', collections })),
      catchError((err: unknown) => {
        const error = asAppError(err);
        return of<ListState>({
          kind: 'error',
          message: error ? collectionMessage(error) : COLLECTIONS_FAILED_MESSAGE,
        });
      }),
      startWith<ListState>({ kind: 'loading' }),
    );
  }
}
