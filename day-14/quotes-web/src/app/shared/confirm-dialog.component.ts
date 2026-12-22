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

import { trapTab } from './focus-trap';

let nextId = 0;

/**
 * An in-app confirmation (never window.confirm): role="alertdialog", focus
 * starts on Cancel and is trapped inside, Esc or a backdrop click cancels.
 * While `busy`, both buttons stay focusable but do nothing (aria-disabled),
 * so focus is never lost. The parent decides where focus goes afterwards.
 */
@Component({
  selector: 'app-confirm-dialog',
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.css',
  host: { '(document:keydown.escape)': 'cancel()' },
})
export class ConfirmDialogComponent {
  readonly title = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input('Confirm');
  readonly busyLabel = input('Working…');
  readonly busy = input(false);

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  readonly titleId = `confirm-title-${nextId}`;
  readonly messageId = `confirm-message-${nextId++}`;

  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancelButton');

  constructor() {
    const body = inject(DOCUMENT).body;
    const overflowBefore = body.style.overflow;
    body.style.overflow = 'hidden';
    inject(DestroyRef).onDestroy(() => {
      body.style.overflow = overflowBefore;
    });
    afterNextRender(() => this.cancelButton().nativeElement.focus());
  }

  confirm(): void {
    if (!this.busy()) {
      this.confirmed.emit();
    }
  }

  cancel(): void {
    if (!this.busy()) {
      this.cancelled.emit();
    }
  }

  onKeydown(event: KeyboardEvent): void {
    trapTab(event, this.dialog().nativeElement);
  }
}
