import { Component, input, output } from '@angular/core';

export type LoadStatus = 'loading' | 'error' | 'empty' | 'ready';

/**
 * The one way pages show loading, error and empty states:
 * - loading: a spinner and text in a role="status" region (the caller sets
 *   aria-busy on the region that is loading);
 * - error: role="alert", usually a describeApiError() message, with an optional Retry;
 * - empty: a plain message;
 * - ready: nothing, so the caller renders its content.
 */
@Component({
  selector: 'app-load-state',
  template: `
    @switch (status()) {
      @case ('loading') {
        <p class="state loading" role="status">
          <span class="spinner" aria-hidden="true"></span>{{ loadingText() }}
        </p>
      }
      @case ('error') {
        <div class="state error">
          <p role="alert">{{ errorText() }}</p>
          @if (retryable()) {
            <button type="button" (click)="retry.emit()">Try again</button>
          }
        </div>
      }
      @case ('empty') {
        <p class="state empty">{{ emptyText() }}</p>
      }
    }
  `,
  styles: `
    .state {
      margin: var(--space-6) auto;
      color: var(--muted);
      text-align: center;
    }

    .loading {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
    }

    .spinner {
      width: 1rem;
      height: 1rem;
      border: 2px solid var(--hairline);
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: spin 800ms linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    /* Empty and error states: centred, friendly, set in the serif face. */
    .empty,
    .error {
      max-width: 32rem;
      padding: var(--space-6) var(--space-5);
      font-family: var(--font-serif);
      font-size: var(--text-xl);
      line-height: 1.4;
      background: var(--surface);
      border: 1px dashed var(--hairline-strong);
      border-radius: var(--radius);
    }

    .empty::before {
      content: '\\201C';
      display: block;
      font-size: 3.5rem;
      line-height: 0.8;
      color: var(--accent);
      opacity: 0.35;
    }

    .error {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-4);
      color: var(--danger);
    }

    .error p {
      display: flex;
      align-items: flex-start;
      gap: var(--space-2);
      margin: 0;
    }

    .error p::before {
      content: '';
      flex: none;
      width: 20px;
      height: 20px;
      margin-top: 0.25em;
      background: var(--icon-alert) center / contain no-repeat;
    }

    button {
      padding: var(--space-2) 18px;
      font-family: var(--font-sans);
      font-size: var(--text-sm);
      font-weight: 500;
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--hairline-strong);
      border-radius: var(--radius-pill);
      cursor: pointer;
    }

    button:hover {
      border-color: var(--ink);
    }

    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation: none;
      }
    }
  `,
})
export class LoadStateComponent {
  readonly status = input.required<LoadStatus>();
  readonly loadingText = input('Loading…');
  readonly errorText = input('Something went wrong.');
  readonly emptyText = input('Nothing here yet.');
  readonly retryable = input(false);
  readonly retry = output<void>();
}
