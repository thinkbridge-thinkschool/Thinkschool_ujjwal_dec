import { Component, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Quote } from '../quotes/quote';
import { QuoteCreateReactiveComponent } from '../quotes/quote-create-reactive.component';
import { QuoteCreateComponent } from '../quotes/quote-create.component';

/** /quotes/new (Signal Forms) and /quotes/new/reactive (Reactive Forms), chosen by route data. */
@Component({
  selector: 'app-create-quote-page',
  imports: [RouterLink, QuoteCreateComponent, QuoteCreateReactiveComponent],
  template: `
    <section class="page narrow">
      <p class="variant">
        @if (variant() === 'reactive') {
          Reactive Forms version ·
          <a routerLink="/quotes/new">Use the Signal Forms version</a>
        } @else {
          Signal Forms version ·
          <a routerLink="/quotes/new/reactive">Use the Reactive Forms version</a>
        }
      </p>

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
    .variant {
      color: #555;
      font-size: 0.9rem;
    }
  `,
})
export class CreateQuotePageComponent {
  /** From the route's data. */
  readonly variant = input<'signal' | 'reactive'>('signal');
  readonly lastCreated = signal<Quote | null>(null);
}
