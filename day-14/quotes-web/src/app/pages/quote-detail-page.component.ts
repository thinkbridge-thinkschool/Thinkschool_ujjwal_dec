import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { QuoteDetailComponent } from '../quotes/quote-detail.component';
import { LoadStateComponent } from '../shared/load-state.component';

/** /quotes/:id: validates the id, then reuses QuoteDetailComponent (loading, 404 and error states). */
@Component({
  selector: 'app-quote-detail-page',
  imports: [RouterLink, QuoteDetailComponent, LoadStateComponent],
  template: `
    <section class="page narrow">
      <p><a routerLink="/">← All quotes</a></p>
      <h2>Quote {{ id() }}</h2>
      @if (quoteId(); as quoteId) {
        <app-quote-detail [quoteId]="quoteId" />
      } @else {
        <app-load-state status="error" [errorText]="invalidIdMessage()" />
      }
    </section>
  `,
})
export class QuoteDetailPageComponent {
  /** The :id route param. */
  readonly id = input.required<string>();
  readonly quoteId = computed(() => (/^[1-9]\d*$/.test(this.id()) ? Number(this.id()) : null));
  readonly invalidIdMessage = computed(() => `"${this.id()}" is not a valid quote id.`);
}
