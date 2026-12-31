import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Home: a faint editorial backdrop (tilted paper sheets, a large quotation
 * mark, one ink line) in the top-right corner, behind the content.
 * Absolutely positioned under a parent with `position: relative; isolation: isolate`,
 * so it never takes space, shifts layout or catches clicks. Decorative only.
 */
@Component({
  selector: 'app-home-backdrop-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      data-illustration="home"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 720 420"
      width="720"
      height="420"
    >
      <rect
        class="sand"
        x="392"
        y="36"
        width="230"
        height="290"
        rx="12"
        transform="rotate(-7 507 181)"
      />
      <rect
        class="sheet"
        x="420"
        y="52"
        width="230"
        height="290"
        rx="12"
        transform="rotate(6 535 197)"
      />
      <g class="rule" transform="rotate(6 535 197)">
        <path d="M452 110h150M452 136h166M452 162h132M452 188h160M452 214h120M452 240h150" />
      </g>
      <g class="mark">
        <circle cx="300" cy="118" r="30" />
        <path d="M273 112c-2-34 18-56 52-64l3 10c-25 10-36 26-36 44z" />
        <circle cx="378" cy="118" r="30" />
        <path d="M351 112c-2-34 18-56 52-64l3 10c-25 10-36 26-36 44z" />
      </g>
      <path class="ink" d="M24 372c120-56 210 34 340-14s210-74 334-24" />
      <circle class="dot" cx="698" cy="334" r="4" />
      <circle class="dot" cx="676" cy="352" r="2.5" />
    </svg>
  `,
  styles: `
    :host {
      position: absolute;
      top: 0;
      right: 0;
      z-index: -1;
      width: min(64%, 640px);
      pointer-events: none;
      opacity: 0.7;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
    }
    .sand {
      fill: var(--sand);
      opacity: 0.55;
    }
    .sheet {
      fill: var(--cream);
      stroke: var(--hairline);
      stroke-width: 1.5;
    }
    .rule,
    .ink {
      fill: none;
      stroke: var(--hairline-strong);
      stroke-width: 2;
      stroke-linecap: round;
    }
    .rule {
      stroke: var(--hairline);
    }
    .mark {
      fill: var(--accent-soft);
    }
    .dot {
      fill: var(--hairline-strong);
    }
  `,
})
export class HomeBackdropIllustrationComponent {}
