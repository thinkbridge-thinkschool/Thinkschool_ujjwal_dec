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
      margin: 1rem 0;
      color: #555;
    }

    .loading {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .spinner {
      width: 1rem;
      height: 1rem;
      border: 2px solid #c7d2fe;
      border-top-color: #4f46e5;
      border-radius: 50%;
      animation: spin 800ms linear infinite;
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    .error {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
      color: #b00020;
    }

    .error p {
      margin: 0;
    }

    button {
      padding: 0.35rem 0.9rem;
      font: inherit;
      cursor: pointer;
    }

    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation: none;
        border-top-color: #c7d2fe;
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
