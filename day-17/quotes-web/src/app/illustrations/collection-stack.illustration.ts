import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Collections, create form: a small stack of paper cards with a "new" mark.
 * Sits beside the form on wider screens, hidden on narrow ones. Decorative only.
 */
@Component({
  selector: 'app-collection-stack-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      data-illustration="collection-create"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 140 100"
      width="140"
      height="100"
    >
      <rect class="back" x="22" y="18" width="84" height="62" rx="7" transform="rotate(-8 64 49)" />
      <rect class="back" x="30" y="16" width="84" height="62" rx="7" transform="rotate(4 72 47)" />
      <rect class="card" x="26" y="24" width="84" height="62" rx="7" />
      <path class="rule" d="M38 42h46M38 54h56M38 66h36" />
      <circle class="badge" cx="110" cy="26" r="13" />
      <path class="plus" d="M110 20v12M104 26h12" />
    </svg>
  `,
  styles: `
    :host {
      display: none;
      pointer-events: none;
    }
    @media (min-width: 36rem) {
      :host {
        display: block;
      }
    }
    svg {
      display: block;
      width: 7.5rem;
      height: auto;
    }
    .back {
      fill: var(--surface-subtle);
      stroke: var(--hairline);
    }
    .card {
      fill: var(--cream);
      stroke: var(--hairline-strong);
      stroke-width: 1.5;
    }
    .rule,
    .plus {
      fill: none;
      stroke-linecap: round;
      stroke-width: 2;
    }
    .rule {
      stroke: var(--hairline-strong);
    }
    .badge {
      fill: var(--accent);
    }
    .plus {
      stroke: var(--surface);
    }
  `,
})
export class CollectionStackIllustrationComponent {}
