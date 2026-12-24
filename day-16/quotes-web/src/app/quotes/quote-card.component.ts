import { DatePipe } from '@angular/common';
import { Component, ElementRef, computed, inject, input, output, viewChild } from '@angular/core';

import { Quote } from './quote';
import { QuoteTransitionService } from './quote-transition';

/**
 * A quote as a card: clamped text, author and date. The card's main control
 * is a real <button>, so it is focusable and announced as a button; Enter and
 * Space open it. Anything projected with the `cardActions` attribute (for
 * example a Delete button) sits next to it, never inside it.
 */
@Component({
  selector: 'app-quote-card',
  imports: [DatePipe],
  templateUrl: './quote-card.component.html',
  styleUrl: './quote-card.component.css',
})
export class QuoteCardComponent {
  readonly quote = input.required<Quote>();

  private readonly transitions = inject(QuoteTransitionService);
  /** view-transition-name for the text: set on this card only while it is the active quote. */
  readonly transitionName = computed(() => this.transitions.cardName(this.quote().id));

  /** Emits the card's button, so whoever opens something can return focus to it. */
  readonly opened = output<HTMLElement>();

  private readonly openButton = viewChild.required<ElementRef<HTMLButtonElement>>('openButton');

  open(): void {
    this.opened.emit(this.openButton().nativeElement);
  }

  /** Enter/Space: open once, and stop the browser from also firing a click. */
  onKey(event: Event): void {
    event.preventDefault();
    this.open();
  }
}
