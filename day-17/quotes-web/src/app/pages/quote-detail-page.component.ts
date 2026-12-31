import { Component, computed, effect, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { QuoteFrameIllustrationComponent } from '../illustrations/quote-frame.illustration';
import { QuoteDetailComponent } from '../quotes/quote-detail.component';
import { parseQuoteId } from '../quotes/quote-id';
import { QuoteTransitionService, quoteTextTransitionName } from '../quotes/quote-transition';
import { LoadStateComponent } from '../shared/load-state.component';

/** /quotes/:id: validates the id, then reuses QuoteDetailComponent (loading, 404 and error states). */
@Component({
  selector: 'app-quote-detail-page',
  imports: [RouterLink, QuoteDetailComponent, LoadStateComponent, QuoteFrameIllustrationComponent],
  styles: `
    h2 {
      margin: var(--space-4) 0 var(--space-5);
      font-size: var(--text-2xl);
    }

    .back {
      margin: 0;
      font-size: var(--text-sm);
    }

    /* Room in the corners for the frame illustration, so it never sits on the text. */
    .framed {
      position: relative;
      padding: var(--space-7) var(--space-5);
    }
  `,
  template: `
    <section class="page narrow">
      <p class="back"><a routerLink="/">← All quotes</a></p>
      <h2>Quote {{ id() }}</h2>
      @if (quoteId(); as quoteId) {
        <div class="framed">
          <app-quote-frame-illustration />
          <app-quote-detail [quoteId]="quoteId" [transitionName]="transitionName()" />
        </div>
      } @else {
        <app-load-state status="error" [errorText]="invalidIdMessage()" />
      }
    </section>
  `,
})
export class QuoteDetailPageComponent {
  /** The :id route param. */
  readonly id = input.required<string>();
  /** The API's quote "id", or null for an id the API could never accept (then no request is sent). */
  readonly quoteId = computed(() => parseQuoteId(this.id()));
  readonly invalidIdMessage = computed(() => `"${this.id()}" is not a valid quote id.`);
  readonly transitionName = computed(() => {
    const id = this.quoteId();
    return id === null ? null : quoteTextTransitionName(id);
  });

  constructor() {
    // Opened directly (or by Back/Forward): the list's card for this quote is
    // the one to morph into when going back.
    const transitions = inject(QuoteTransitionService);
    effect(() => {
      const id = this.quoteId();
      if (id !== null) transitions.mark(id);
    });
  }
}
