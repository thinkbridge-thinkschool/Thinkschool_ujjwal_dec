import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

import { restoreFocus, trapTab } from '../shared/focus-trap';
import { Quote } from './quote';

let nextId = 0;

/**
 * A large banner with one quote's full text and author.
 * Closes on the X button, a backdrop click or Esc. While open: focus moves
 * into the dialog and is trapped there, and the page behind does not scroll.
 * On close, focus goes back to `returnFocusTo` (or whatever had focus before).
 * Extra controls (for example Delete) can be projected into the footer.
 */
@Component({
  selector: 'app-quote-preview-modal',
  templateUrl: './quote-preview-modal.component.html',
  styleUrl: './quote-preview-modal.component.css',
  host: { '(document:keydown.escape)': 'close()' },
})
export class QuotePreviewModalComponent {
  readonly quote = input.required<Quote>();
  /** The element to focus after closing, usually the card that opened the preview. */
  readonly returnFocusTo = input<HTMLElement | null>(null);
  readonly closed = output<void>();

  readonly titleId = `quote-preview-title-${nextId}`;
  readonly textId = `quote-preview-text-${nextId++}`;

  private readonly document = inject(DOCUMENT);
  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');
  private readonly focusedBefore = this.document.activeElement;
  private closing = false;

  constructor() {
    const body = this.document.body;
    const overflowBefore = body.style.overflow;
    body.style.overflow = 'hidden';
    inject(DestroyRef).onDestroy(() => {
      body.style.overflow = overflowBefore;
    });

    afterNextRender(() => this.closeButton().nativeElement.focus());
  }

  close(): void {
    if (this.closing) {
      return;
    }
    this.closing = true;
    restoreFocus(this.returnFocusTo() ?? this.focusedBefore);
    this.closed.emit();
  }

  onKeydown(event: KeyboardEvent): void {
    trapTab(event, this.dialog().nativeElement);
  }
}
