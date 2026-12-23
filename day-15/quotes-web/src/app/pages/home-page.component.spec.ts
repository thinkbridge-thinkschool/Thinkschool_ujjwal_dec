import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { Quote } from '../quotes/quote';
import { quote } from '../testing/test-quotes';
import { HomePageComponent } from './home-page.component';

describe('HomePageComponent grid', () => {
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
  });

  afterEach(() => http.verify());

  function root(): HTMLElement {
    const el = harness.routeNativeElement;
    if (!el) throw new Error('no routed component');
    return el;
  }

  async function load(quotes: Quote[]): Promise<void> {
    await harness.navigateByUrl('/');
    http.expectOne((r) => r.url === '/api/quotes').flush(quotes);
    await harness.fixture.whenStable();
  }

  it('shows each quote as a card in the grid', async () => {
    await load([quote(1), quote(2), quote(3)]);
    const cards = root().querySelectorAll('.grid > li');
    expect(cards.length).toBe(3);
    expect(cards[0].textContent).toContain('Quote text 1');
    expect(cards[0].textContent).toContain('Author 1');
  });

  it('the search box filters the cards on the current page', async () => {
    await load([quote(1, { author: 'Mark Twain' }), quote(2, { author: 'Ada Lovelace' })]);
    const input = root().querySelector<HTMLInputElement>('input[type="search"]');
    if (!input) throw new Error('search missing');

    input.value = 'twain';
    input.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(root().querySelectorAll('.grid > li').length).toBe(1);

    input.value = 'nobody';
    input.dispatchEvent(new Event('input'));
    await harness.fixture.whenStable();
    expect(root().querySelector('.grid')).toBeNull();
    expect(root().textContent).toContain('No quotes on this page match "nobody".');
  });
});
