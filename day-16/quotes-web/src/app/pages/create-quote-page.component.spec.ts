import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { CreateQuotePageComponent } from './create-quote-page.component';

describe('CreateQuotePageComponent form-version switch', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [
            { path: 'quotes/new', component: CreateQuotePageComponent, data: { variant: 'signal' } },
            { path: 'quotes/new/reactive', component: CreateQuotePageComponent, data: { variant: 'reactive' } },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  function switchLinks(): { nav: HTMLElement; signal: HTMLAnchorElement; reactive: HTMLAnchorElement } {
    const nav = harness.routeNativeElement?.querySelector<HTMLElement>('nav[aria-label="Form version"]');
    const links = nav?.querySelectorAll<HTMLAnchorElement>('a');
    if (!nav || links?.length !== 2) throw new Error('form-version switch missing');
    return { nav, signal: links[0], reactive: links[1] };
  }

  it('on /quotes/new marks only "Signal Forms" as the current page', async () => {
    await harness.navigateByUrl('/quotes/new');
    const { signal, reactive } = switchLinks();

    expect(signal.textContent?.trim()).toBe('Signal Forms');
    expect(signal.getAttribute('href')).toBe('/quotes/new');
    expect(signal.getAttribute('aria-current')).toBe('page');
    expect(signal.classList.contains('active')).toBe(true);
    expect(reactive.hasAttribute('aria-current')).toBe(false);
    expect(reactive.classList.contains('active')).toBe(false);
    expect(harness.routeNativeElement?.querySelector('#quote-author')).not.toBeNull();
  });

  it('on /quotes/new/reactive marks only "Reactive Forms" as the current page', async () => {
    await harness.navigateByUrl('/quotes/new/reactive');
    const { signal, reactive } = switchLinks();

    expect(reactive.textContent?.trim()).toBe('Reactive Forms');
    expect(reactive.getAttribute('href')).toBe('/quotes/new/reactive');
    expect(reactive.getAttribute('aria-current')).toBe('page');
    expect(reactive.classList.contains('active')).toBe(true);
    expect(signal.hasAttribute('aria-current')).toBe(false);
    expect(harness.routeNativeElement?.querySelector('#rf-quote-author')).not.toBeNull();
  });

  it('clicking the other option switches form', async () => {
    await harness.navigateByUrl('/quotes/new');
    switchLinks().reactive.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/quotes/new/reactive');
    expect(switchLinks().reactive.getAttribute('aria-current')).toBe('page');
  });
});
