import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * /quotes/:id: an opening mark and ink rule in the top-left corner and a
 * closing pair in the bottom-right, framing the quote. Overlays its parent
 * (which needs `position: relative` and padding for the corners), never
 * covers the text and never catches clicks. Decorative only.
 */
@Component({
  selector: 'app-quote-frame-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      data-illustration="quote-frame"
      class="corner start"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 160 56"
      width="160"
      height="56"
    >
      <circle cx="16" cy="38" r="12" />
      <path d="M5 35c-1-16 8-27 24-31l2 5c-12 4-17 12-17 22z" />
      <circle cx="46" cy="38" r="12" />
      <path d="M35 35c-1-16 8-27 24-31l2 5c-12 4-17 12-17 22z" />
      <path class="ink" d="M72 30c26-6 54-6 84 0" />
    </svg>
    <svg
      class="corner end"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 160 56"
      width="160"
      height="56"
    >
      <g transform="rotate(180 80 28)">
        <circle cx="16" cy="38" r="12" />
        <path d="M5 35c-1-16 8-27 24-31l2 5c-12 4-17 12-17 22z" />
        <circle cx="46" cy="38" r="12" />
        <path d="M35 35c-1-16 8-27 24-31l2 5c-12 4-17 12-17 22z" />
        <path class="ink" d="M72 30c26-6 54-6 84 0" />
      </g>
    </svg>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    .corner {
      position: absolute;
      width: 7.5rem;
      height: auto;
      fill: var(--accent-soft);
    }
    .start {
      top: 0;
      left: 0;
    }
    .end {
      right: 0;
      bottom: 0;
    }
    .ink {
      fill: none;
      stroke: var(--hairline-strong);
      stroke-width: 2;
      stroke-linecap: round;
    }
  `,
})
export class QuoteFrameIllustrationComponent {}
