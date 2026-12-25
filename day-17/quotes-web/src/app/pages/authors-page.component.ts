import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';

import { AuthorStats, AuthorStatsService } from '../authors/author-stats.service';
import { asAppError } from '../http/app-error';
import { LoadStateComponent, LoadStatus } from '../shared/load-state.component';

export const AUTHORS_FAILED_MESSAGE = 'Something went wrong while loading authors.';

type AuthorsState =
  | { kind: 'loading' }
  | { kind: 'loaded'; rows: AuthorStats[] }
  | { kind: 'error'; message: string };

/** /authors: GET /api/authors/stats as a table. Anonymous. */
@Component({
  selector: 'app-authors-page',
  imports: [DatePipe, LoadStateComponent],
  template: `
    <section class="page narrow">
      <header class="hero">
        <p class="eyebrow">Authors</p>
        <h2>Who said what</h2>
        <p class="subtitle">Every author, how many of their quotes are here, and the latest one.</p>
      </header>

      <div [attr.aria-busy]="viewStatus() === 'loading' ? 'true' : null">
        <app-load-state
          [status]="viewStatus()"
          loadingText="Loading authors…"
          [errorText]="errorMessage()"
          emptyText="No authors yet."
          [retryable]="true"
          (retry)="reload()"
        />
        @if (viewStatus() === 'ready') {
          <table>
            <caption class="visually-hidden">
              Authors, A to Z
            </caption>
            <thead>
              <tr>
                <th scope="col">Author</th>
                <th scope="col" class="num">Quotes</th>
                <th scope="col">Latest quote</th>
                <th scope="col">Added</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.author) {
                <tr>
                  <th scope="row">{{ row.author }}</th>
                  <td class="num">{{ row.quoteCount }}</td>
                  <td class="latest">“{{ row.latestQuote }}”</td>
                  <td>
                    <time [attr.datetime]="row.latestAt">{{
                      row.latestAt | date: 'mediumDate'
                    }}</time>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </section>
  `,
  styles: `
    .hero {
      margin-bottom: var(--space-5);
    }

    .eyebrow {
      margin: 0;
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--accent);
    }

    h2 {
      margin: var(--space-2) 0;
      font-size: var(--text-2xl);
    }

    .subtitle {
      margin: 0;
      color: var(--muted);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: var(--radius);
      box-shadow: var(--shadow-1);
      overflow: hidden;
    }

    th,
    td {
      padding: var(--space-3) var(--space-4);
      text-align: left;
      vertical-align: top;
      border-bottom: 1px solid var(--hairline);
    }

    thead th {
      font-size: var(--text-xs);
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--muted);
      background: var(--surface-subtle);
    }

    tbody tr:last-child > * {
      border-bottom: none;
    }

    tbody th {
      font-family: var(--font-serif);
      font-weight: 600;
    }

    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    .latest {
      font-family: var(--font-serif);
      color: var(--ink);
    }

    time {
      white-space: nowrap;
      font-size: var(--text-sm);
      color: var(--muted);
    }
  `,
})
export class AuthorsPageComponent {
  private readonly stats = inject(AuthorStatsService);
  private readonly reloads = signal(0);

  private readonly state = toSignal(toObservable(this.reloads).pipe(switchMap(() => this.load())), {
    initialValue: { kind: 'loading' } as AuthorsState,
  });

  readonly rows = computed(() => {
    const state = this.state();
    return state.kind === 'loaded' ? state.rows : [];
  });
  readonly errorMessage = computed(() => {
    const state = this.state();
    return state.kind === 'error' ? state.message : '';
  });
  readonly viewStatus = computed<LoadStatus>(() => {
    const state = this.state();
    if (state.kind !== 'loaded') return state.kind;
    return state.rows.length === 0 ? 'empty' : 'ready';
  });

  reload(): void {
    this.reloads.update((n) => n + 1);
  }

  private load(): Observable<AuthorsState> {
    return this.stats.getStats().pipe(
      map((rows): AuthorsState => ({ kind: 'loaded', rows })),
      catchError((err: unknown) =>
        of<AuthorsState>({
          kind: 'error',
          message: asAppError(err)?.message ?? AUTHORS_FAILED_MESSAGE,
        }),
      ),
      startWith<AuthorsState>({ kind: 'loading' }),
    );
  }
}
