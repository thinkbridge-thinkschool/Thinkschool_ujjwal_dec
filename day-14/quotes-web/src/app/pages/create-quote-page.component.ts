import { Component, input, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { Quote } from '../quotes/quote';
import { QuoteCreateReactiveComponent } from '../quotes/quote-create-reactive.component';
import { QuoteCreateComponent } from '../quotes/quote-create.component';

/** /quotes/new (Signal Forms) and /quotes/new/reactive (Reactive Forms), chosen by route data. */
@Component({
  selector: 'app-create-quote-page',
  imports: [RouterLink, RouterLinkActive, QuoteCreateComponent, QuoteCreateReactiveComponent],
  template: `
    <section class="page narrow">
      <nav class="form-switch" aria-label="Form version">
        <a
          routerLink="/quotes/new"
          routerLinkActive="active"
          [routerLinkActiveOptions]="{ exact: true }"
          ariaCurrentWhenActive="page"
        >Signal Forms</a>
        <a
          routerLink="/quotes/new/reactive"
          routerLinkActive="active"
          [routerLinkActiveOptions]="{ exact: true }"
          ariaCurrentWhenActive="page"
        >Reactive Forms</a>
      </nav>

      @if (variant() === 'reactive') {
        <app-quote-create-reactive (created)="lastCreated.set($event)" />
      } @else {
        <app-quote-create (created)="lastCreated.set($event)" />
      }

      @if (lastCreated(); as q) {
        <p class="next">
          <a [routerLink]="['/quotes', q.id]">View quote {{ q.id }}</a> ·
          <a routerLink="/">Back to all quotes</a>
        </p>
      }
    </section>
  `,
  styles: `
    /* Segmented switch between the two create-form versions. */
    .form-switch {
      display: flex;
      width: fit-content;
      margin: 0 auto var(--space-5);
      padding: var(--space-1);
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: var(--radius-pill);
      box-shadow: var(--shadow-1);
    }

    .form-switch a {
      padding: var(--space-2) var(--space-4);
      font-size: var(--text-sm);
      font-weight: 500;
      color: var(--muted);
      text-decoration: none;
      white-space: nowrap;
      border-radius: var(--radius-pill);
      transition:
        color 150ms var(--ease),
        background-color 150ms var(--ease);
    }

    .form-switch a:hover {
      color: var(--ink);
    }

    .form-switch a.active {
      color: #fff;
      background: var(--accent);
    }

    .form-switch a:focus-visible {
      outline-offset: 2px;
    }

    .next {
      text-align: center;
    }
  `,
})
export class CreateQuotePageComponent {
  /** From the route's data. */
  readonly variant = input<'signal' | 'reactive'>('signal');
  readonly lastCreated = signal<Quote | null>(null);
}
