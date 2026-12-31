import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Collections, "no collections yet": an empty paper tray with a dashed slot
 * and two loose slips waiting to be filed. Decorative only.
 */
@Component({
  selector: 'app-empty-collections-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      data-illustration="collections-empty"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 240 150"
      width="240"
      height="150"
    >
      <path class="ground" d="M16 132c60-8 148-8 208 0" />
      <rect class="slot" x="70" y="34" width="100" height="70" rx="8" />
      <path class="tray" d="M44 92h152l-14 34H58z" />
      <path class="lip" d="M44 92h152" />
      <g transform="rotate(-14 42 52)">
        <rect class="slip" x="22" y="38" width="40" height="28" rx="4" />
        <path class="rule" d="M30 48h22M30 56h16" />
      </g>
      <g transform="rotate(12 198 44)">
        <rect class="slip" x="180" y="30" width="38" height="28" rx="4" />
        <path class="rule" d="M188 40h20M188 48h14" />
      </g>
      <circle class="dot" cx="120" cy="20" r="3" />
    </svg>
  `,
  styles: `
    :host {
      display: block;
      pointer-events: none;
      margin-bottom: var(--space-4);
    }
    svg {
      display: block;
      width: min(100%, 12.5rem);
      height: auto;
      margin-inline: auto;
    }
    .ground,
    .rule,
    .lip {
      fill: none;
      stroke-linecap: round;
      stroke-width: 2;
    }
    .ground,
    .lip {
      stroke: var(--hairline-strong);
    }
    .rule {
      stroke: var(--hairline);
    }
    .slot {
      fill: none;
      stroke: var(--hairline-strong);
      stroke-width: 1.5;
      stroke-dasharray: 6 5;
    }
    .tray {
      fill: var(--sand);
    }
    .slip {
      fill: var(--cream);
      stroke: var(--hairline-strong);
    }
    .dot {
      fill: var(--accent);
    }
  `,
})
export class EmptyCollectionsIllustrationComponent {}
