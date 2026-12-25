import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { HomePageComponent } from '../pages/home-page.component';
import { quote } from '../testing/test-quotes';
import { Quote } from './quote';
import { QuotePreviewModalComponent } from './quote-preview-modal.component';

@Component({
  imports: [QuotePreviewModalComponent],
  template: `
    <button type="button" id="opener">Open</button>
    @if (open()) {
      <app-quote-preview-modal [quote]="quote" (closed)="open.set(false)">
        <button type="button" id="extra">Extra action</button>
      </app-quote-preview-modal>
    }
  `,
})
class HostComponent {
  readonly open = signal(false);
  readonly quote: Quote = quote(3, { text: 'The full, unclamped quote text.', author: 'Grace Hopper' });
}

describe('QuotePreviewModalComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let root: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  async function openModal(): Promise<HTMLElement> {
    root.querySelector<HTMLButtonElement>('#opener')?.focus();
    fixture.componentInstance.open.set(true);
    await fixture.whenStable();
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error('dialog missing');
    return dialog;
  }

  it('is a labelled modal dialog with the full text and the author, and focus moves into it', async () => {
    const dialog = await openModal();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const title = root.querySelector(`#${dialog.getAttribute('aria-labelledby')}`);
    expect(title?.textContent?.trim()).toBe('Quote by Grace Hopper');
    expect(dialog.querySelector('blockquote')?.textContent?.trim()).toBe('The full, unclamped quote text.');
    expect(dialog.querySelector('figcaption')?.textContent).toContain('Grace Hopper');
    expect(document.activeElement).toBe(dialog.querySelector('button.close'));
  });

  it('Esc closes it and focus returns to the element that had focus', async () => {
    await openModal();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement?.id).toBe('opener');
  });

  it('a backdrop click closes it; a click inside the dialog does not', async () => {
    const dialog = await openModal();
    dialog.querySelector('blockquote')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();

    root.querySelector<HTMLElement>('[data-testid="modal-backdrop"]')?.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });

  it('the X button closes it', async () => {
    const dialog = await openModal();
    dialog.querySelector<HTMLButtonElement>('button.close')?.click();
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
  });

  it('traps Tab inside the dialog', async () => {
    const dialog = await openModal();
    const close = dialog.querySelector<HTMLButtonElement>('button.close');
    const extra = dialog.querySelector<HTMLButtonElement>('#extra');

    extra?.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    extra?.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(close);

    const shiftTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    close?.dispatchEvent(shiftTab);
    expect(document.activeElement).toBe(extra);
  });

  it('locks body scroll while open and restores it on close', async () => {
    document.body.style.overflow = '';
    await openModal();
    expect(document.body.style.overflow).toBe('hidden');
    fixture.componentInstance.open.set(false);
    await fixture.whenStable();
    expect(document.body.style.overflow).toBe('');
  });
});

describe('Home: preview modal from a card', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '', component: HomePageComponent }], withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/');
    http.expectOne((r) => r.url === '/api/quotes').flush([quote(1), quote(2)]);
    await harness.fixture.whenStable();
  });

  afterEach(() => http.verify());

  function root(): HTMLElement {
    const el = harness.routeNativeElement;
    if (!el) throw new Error('no routed component');
    return el;
  }

  it('Enter on a card opens the preview; Esc closes it and focus returns to that card', async () => {
    const secondCard = root().querySelectorAll<HTMLButtonElement>('app-quote-card button.open')[1];
    secondCard.focus();
    secondCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    await harness.fixture.whenStable();

    const dialog = root().querySelector('[role="dialog"]');
    expect(dialog?.querySelector('blockquote')?.textContent?.trim()).toBe('Quote text 2');
    expect(dialog?.contains(document.activeElement)).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await harness.fixture.whenStable();
    expect(root().querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(secondCard);
  });

  it('a backdrop click closes the preview and focus returns to the card', async () => {
    const firstCard = root().querySelector<HTMLButtonElement>('app-quote-card button.open');
    firstCard?.click();
    await harness.fixture.whenStable();

    root().querySelector<HTMLElement>('[data-testid="modal-backdrop"]')?.click();
    await harness.fixture.whenStable();
    expect(root().querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(firstCard);
  });
});
