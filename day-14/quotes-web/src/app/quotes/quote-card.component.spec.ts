import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { quote } from '../testing/test-quotes';
import { Quote } from './quote';
import { QuoteCardComponent } from './quote-card.component';

@Component({
  imports: [QuoteCardComponent],
  template: `<app-quote-card [quote]="quote()" (opened)="opened.push($event)" />`,
})
class HostComponent {
  readonly quote = signal<Quote>(
    quote(7, { text: 'Simplicity is prerequisite for reliability.', author: 'Edsger Dijkstra' }),
  );
  readonly opened: HTMLElement[] = [];
}

describe('QuoteCardComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let root: HTMLElement;

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  function openButton(): HTMLButtonElement {
    const el = root.querySelector<HTMLButtonElement>('button.open');
    if (!el) throw new Error('open button missing');
    return el;
  }

  it('renders the text, the author and the date', () => {
    expect(root.querySelector('.text')?.textContent?.trim()).toBe(
      'Simplicity is prerequisite for reliability.',
    );
    expect(root.querySelector('.author')?.textContent?.trim()).toBe('Edsger Dijkstra');
    expect(root.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-10T11:01:40');
  });

  it('is a focusable button', () => {
    openButton().focus();
    expect(document.activeElement).toBe(openButton());
    expect(openButton().type).toBe('button');
  });

  it('Enter opens the card once and emits its button for focus return', () => {
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    openButton().dispatchEvent(enter);
    expect(fixture.componentInstance.opened).toEqual([openButton()]);
    expect(enter.defaultPrevented).toBe(true);
  });

  it('Space and click open it too', () => {
    openButton().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true }));
    openButton().click();
    expect(fixture.componentInstance.opened.length).toBe(2);
  });
});
