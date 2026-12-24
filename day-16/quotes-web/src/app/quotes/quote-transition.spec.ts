import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  ViewTransitionInfo,
  provideRouter,
  withComponentInputBinding,
  withViewTransitions,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
import { quote } from '../testing/test-quotes';
import {
  NO_ANIMATION_CLASS,
  QuoteTransitionService,
  onQuoteViewTransition,
  quoteTextTransitionName,
} from './quote-transition';

describe('list <-> detail view transition names', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        // Same features as app.config; jsdom has no document.startViewTransition,
        // so this also proves navigation works without the API.
        provideRouter(
          routes,
          withComponentInputBinding(),
          withViewTransitions({ onViewTransitionCreated: onQuoteViewTransition }),
        ),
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

  const namesOnPage = () =>
    Array.from(root().querySelectorAll<HTMLElement>('*'))
      .map((el) => el.style.getPropertyValue('view-transition-name'))
      .filter(Boolean);

  function cardText(id: number): HTMLElement {
    const card = Array.from(root().querySelectorAll<HTMLElement>('.grid > li')).find((li) =>
      li.textContent?.includes(`Quote text ${id}`),
    );
    const text = card?.querySelector<HTMLElement>('.text');
    if (!text) throw new Error(`card ${id} missing`);
    return text;
  }

  async function openList(): Promise<void> {
    await harness.navigateByUrl('/');
    http.expectOne((r) => r.url === '/api/quotes').flush([quote(1), quote(5), quote(9)]);
    await harness.fixture.whenStable();
  }

  it('the clicked card and the detail page share quote-text-{id}; no other element has a name', async () => {
    await openList();
    expect(namesOnPage()).toEqual([]); // nothing named before a click

    const link = Array.from(root().querySelectorAll<HTMLAnchorElement>('a.open-page')).find(
      (a) => a.getAttribute('href') === '/quotes/5',
    );
    if (!link) throw new Error('Open link for quote 5 missing');
    link.click();
    await harness.fixture.whenStable();

    // Detail page: rendered from the list's copy at once, then refreshed.
    expect(root().querySelector('blockquote')?.style.getPropertyValue('view-transition-name')).toBe(
      'quote-text-5',
    );
    http.expectOne('/api/quotes/5').flush(quote(5));
    await harness.fixture.whenStable();
    expect(namesOnPage()).toEqual(['quote-text-5']);
  });

  it('card name matches the detail name for the same id, and only that card has it', async () => {
    await openList();
    TestBed.inject(QuoteTransitionService).mark(9);
    await harness.fixture.whenStable();
    expect(cardText(9).style.getPropertyValue('view-transition-name')).toBe(
      quoteTextTransitionName(9),
    );
    expect(namesOnPage()).toEqual(['quote-text-9']);
  });

  it('Back (detail -> list): the list renders from cache at once and the same card carries the name', async () => {
    await openList();
    await harness.navigateByUrl('/quotes/5');
    http.expectOne('/api/quotes/5').flush(quote(5));
    await harness.fixture.whenStable();

    await harness.navigateByUrl('/'); // what the Back button does
    // Before the refresh request answers, the cached cards are already there:
    expect(cardText(5).style.getPropertyValue('view-transition-name')).toBe('quote-text-5');
    expect(namesOnPage()).toEqual(['quote-text-5']);
    http.expectOne((r) => r.url === '/api/quotes').flush([quote(1), quote(5), quote(9)]);
    await harness.fixture.whenStable();
    expect(namesOnPage()).toEqual(['quote-text-5']);
  });

  it('the modal has a link to the full page', async () => {
    await openList();
    root().querySelector<HTMLButtonElement>('.grid > li button.open')?.click();
    await harness.fixture.whenStable();
    expect(root().querySelector('[role="dialog"] a.open-page')?.getAttribute('href')).toBe(
      '/quotes/1',
    );
  });
});

describe('onQuoteViewTransition', () => {
  function snapshot(path: string, id?: string): ActivatedRouteSnapshot {
    const leaf = { routeConfig: { path }, paramMap: { get: () => id ?? null }, firstChild: null };
    return { firstChild: leaf } as unknown as ActivatedRouteSnapshot;
  }

  let finish: () => void;

  function run(from: ActivatedRouteSnapshot, to: ActivatedRouteSnapshot, reducedMotion = false) {
    const skipTransition = vi.fn();
    const finished = new Promise<void>((resolve) => (finish = resolve));
    TestBed.configureTestingModule({});
    const view = TestBed.inject(DOCUMENT).defaultView as Window;
    vi.spyOn(view, 'matchMedia').mockReturnValue({ matches: reducedMotion } as MediaQueryList);
    TestBed.runInInjectionContext(() =>
      onQuoteViewTransition({
        transition: { skipTransition, finished } as unknown as ViewTransition,
        from,
        to,
      } as ViewTransitionInfo),
    );
    return {
      skipTransition,
      animated: !document.documentElement.classList.contains(NO_ANIMATION_CLASS),
      active: TestBed.inject(QuoteTransitionService).activeId(),
    };
  }

  beforeEach(() => {
    if (!window.matchMedia) {
      window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.classList.remove(NO_ANIMATION_CLASS);
  });

  it('list -> detail animates and marks the quote', () => {
    const { animated, active, skipTransition } = run(snapshot(''), snapshot('quotes/:id', '5'));
    expect(animated).toBe(true);
    expect(active).toBe(5);
    expect(skipTransition).not.toHaveBeenCalled();
  });

  it('detail -> list (Back) animates and marks the quote being left', () => {
    const { animated, active } = run(snapshot('quotes/:id', '7'), snapshot(''));
    expect(animated).toBe(true);
    expect(active).toBe(7);
  });

  it('prefers-reduced-motion: no animation, and no skipTransition (which Angular logs as an error in dev)', async () => {
    const { animated, skipTransition } = run(snapshot(''), snapshot('quotes/:id', '5'), true);
    expect(animated).toBe(false);
    expect(skipTransition).not.toHaveBeenCalled();
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.documentElement.classList.contains(NO_ANIMATION_CLASS)).toBe(false);
  });

  it.each([
    ['list -> list (pagination)', snapshot(''), snapshot('')],
    ['list -> login', snapshot(''), snapshot('login')],
    ['list -> invalid id', snapshot(''), snapshot('quotes/:id', 'abc')],
  ])('%s does not animate', (_label, from, to) => {
    expect(run(from, to).animated).toBe(false);
  });
});
