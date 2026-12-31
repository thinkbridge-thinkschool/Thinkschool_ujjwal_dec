import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Log in / register: an open book with a quotation mark and an ink flourish.
 * Shown beside the form on wide screens and hidden on small ones, so it never
 * pushes the form down. Decorative only.
 */
@Component({
  selector: 'app-open-book-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    <svg
      data-illustration="open-book"
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 320 260"
      width="320"
      height="260"
    >
      <ellipse class="shadow" cx="160" cy="232" rx="124" ry="10" />
      <path class="page" d="M160 72c-40-18-90-18-130-6v150c40-12 90-12 130 6z" />
      <path class="page" d="M160 72c40-18 90-18 130-6v150c-40-12-90-12-130 6z" />
      <path class="spine" d="M160 72v150" />
      <path
        class="rule"
        d="M48 96c32-8 70-8 98 2M48 116c32-8 70-8 98 2M48 136c32-8 70-8 98 2M48 156c32-8 60-8 80 1M48 176c32-8 70-8 98 2"
      />
      <path
        class="rule"
        d="M174 140c28-10 66-10 98-2M174 160c28-10 66-10 98-2M174 180c22-8 50-8 70-2"
      />
      <g class="mark">
        <circle cx="196" cy="110" r="9" />
        <path d="M188 108c-1-11 6-18 17-21l1 3c-8 3-12 8-12 14z" />
        <circle cx="222" cy="110" r="9" />
        <path d="M214 108c-1-11 6-18 17-21l1 3c-8 3-12 8-12 14z" />
      </g>
      <path class="ink" d="M84 44c40-30 112-32 152-6" />
      <circle class="dot" cx="244" cy="44" r="3.5" />
      <g class="soft">
        <circle cx="54" cy="36" r="13" />
        <path d="M42 33c-1-15 8-25 23-29l1 5c-11 4-16 11-16 20z" />
      </g>
    </svg>
  `,
  styles: `
    :host {
      display: none;
      pointer-events: none;
    }
    @media (min-width: 60rem) {
      :host {
        display: block;
      }
    }
    svg {
      display: block;
      width: 100%;
      max-width: 22rem;
      height: auto;
      margin-inline: auto;
    }
    .shadow {
      fill: var(--sand);
    }
    .page {
      fill: var(--surface);
      stroke: var(--hairline-strong);
      stroke-width: 1.5;
      stroke-linejoin: round;
    }
    .spine,
    .rule,
    .ink {
      fill: none;
      stroke-linecap: round;
    }
    .spine {
      stroke: var(--hairline-strong);
      stroke-width: 1.5;
    }
    .rule {
      stroke: var(--hairline);
      stroke-width: 2;
    }
    .ink {
      stroke: var(--accent);
      stroke-width: 2;
    }
    .mark,
    .dot {
      fill: var(--accent);
    }
    .soft {
      fill: var(--accent-soft);
    }
  `,
})
export class OpenBookIllustrationComponent {}
