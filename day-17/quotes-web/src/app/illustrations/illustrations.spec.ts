import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
import { AuthService } from '../auth/auth.service';
import { appInterceptors } from '../http/interceptors';
import { RETRY_CONFIG } from '../http/retry.interceptor';
import { fakeJwt } from '../testing/test-jwt';
import { quote } from '../testing/test-quotes';
import { CollectionStackIllustrationComponent } from './collection-stack.illustration';
import { EmptyCollectionsIllustrationComponent } from './empty-collections.illustration';
import { HomeBackdropIllustrationComponent } from './home-backdrop.illustration';
import { OpenBookIllustrationComponent } from './open-book.illustration';
import { QuoteFrameIllustrationComponent } from './quote-frame.illustration';

const FOCUSABLE = 'a, button, input, select, textarea, [tabindex], [href]';

/** Decorative and silent: hidden from assistive tech, nothing to focus, no text, space reserved. */
function expectDecorative(svg: SVGSVGElement | null | undefined): void {
  expect(svg).toBeTruthy();
  const el = svg as SVGSVGElement;
  expect(el.getAttribute('aria-hidden')).toBe('true');
  expect(el.getAttribute('focusable')).toBe('false');
  expect(el.querySelector(FOCUSABLE)).toBeNull();
  expect(el.querySelector('text, title, desc')).toBeNull();
  expect(el.textContent?.trim()).toBe('');
  // viewBox + width/height: the browser knows the aspect ratio before painting (no layout shift).
  expect(el.getAttribute('viewBox')).toMatch(/^0 0 \d+ \d+$/);
  expect(Number(el.getAttribute('width'))).toBeGreaterThan(0);
  expect(Number(el.getAttribute('height'))).toBeGreaterThan(0);
  // Colours come from the theme (CSS classes using var(--…)), never hard-coded in the markup.
  expect(el.outerHTML).not.toMatch(/fill="#|stroke="#/);
}

describe('illustration components', () => {
  it.each<[string, Type<unknown>, string]>([
    ['home backdrop', HomeBackdropIllustrationComponent, 'home'],
    ['open book', OpenBookIllustrationComponent, 'open-book'],
    ['collection stack', CollectionStackIllustrationComponent, 'collection-create'],
    ['empty collections', EmptyCollectionsIllustrationComponent, 'collections-empty'],
    ['quote frame', QuoteFrameIllustrationComponent, 'quote-frame'],
  ])('%s is decorative only', async (_name, component, id) => {
    const fixture = TestBed.createComponent(component);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector(`svg[data-illustration="${id}"]`)).not.toBeNull();
    for (const svg of host.querySelectorAll('svg')) {
      expectDecorative(svg);
    }
  });
});

describe('illustrations on their pages (real routes)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding()),
        { provide: RETRY_CONFIG, useValue: { maxRetries: 0, baseDelayMs: 1 } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  const root = () => harness.routeNativeElement as HTMLElement;
  const illustration = (id: string) =>
    root().querySelector<SVGSVGElement>(`svg[data-illustration="${id}"]`);

  async function open(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  function logIn(): void {
    TestBed.inject(AuthService).login('me@example.com', 'pw').subscribe();
    http.expectOne('/api/auth/login').flush({
      access_token: fakeJwt({ sub: '42', email: 'me@example.com' }),
      refresh_token: 'r',
      expires_in: 3600,
    });
  }

  it('home: backdrop behind the content, before the heading in the DOM but hidden', async () => {
    await open('/');
    http.match((r) => r.url.startsWith('/api/quotes')).forEach((r) => r.flush([]));
    await harness.fixture.whenStable();

    const svg = illustration('home');
    expectDecorative(svg);
    // The heading is still the first thing a screen reader meets.
    expect(root().querySelector('h2')?.textContent?.trim()).toBe('Words worth keeping');
  });

  it.each(['/login', '/register'])('%s: open book beside the form', async (url) => {
    await open(url);

    expectDecorative(illustration('open-book'));
    // Same keyboard order as before: the first focusable is still the email field.
    expect(root().querySelector('input, button, a')?.id).toMatch(/-email$/);
  });

  it('collections: create form and empty state both have their illustration', async () => {
    logIn();
    await open('/collections');
    http.expectOne('/api/collections').flush([]);
    await harness.fixture.whenStable();

    expectDecorative(
      root().querySelector<SVGSVGElement>('form.new svg[data-illustration="collection-create"]'),
    );
    expectDecorative(illustration('collections-empty'));
    expect(root().textContent).toContain('No collections yet.');
  });

  it('collections: no empty-state illustration once there are collections', async () => {
    logIn();
    await open('/collections');
    http.expectOne('/api/collections').flush([{ id: 7, name: 'Stoics', quoteCount: 1 }]);
    await harness.fixture.whenStable();

    expect(illustration('collection-create')).not.toBeNull();
    expect(illustration('collections-empty')).toBeNull();
  });

  it('quote page: a frame around the quote that leaves the quote text untouched', async () => {
    await open('/quotes/42');
    http.expectOne('/api/quotes/42').flush(quote(42));
    await harness.fixture.whenStable();

    const svg = illustration('quote-frame');
    expectDecorative(svg);
    const blockquote = root().querySelector('blockquote');
    expect(blockquote?.textContent).toBe(quote(42).text);
    expect(blockquote?.contains(svg as Node)).toBe(false);
  });
});
