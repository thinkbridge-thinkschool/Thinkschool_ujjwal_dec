import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { quote } from '../testing/test-quotes';
import { HomePageComponent, parsePage, parseSize } from './home-page.component';

describe('HomePageComponent pagination', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '', component: HomePageComponent }], withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  function root(): HTMLElement {
    const el = harness.routeNativeElement;
    if (!el) throw new Error('no routed component');
    return el;
  }

  function button(label: string): HTMLButtonElement {
    const found = Array.from(root().querySelectorAll<HTMLButtonElement>('.pager button')).find((b) =>
      b.textContent?.includes(label),
    );
    if (!found) throw new Error(`${label} button missing`);
    return found;
  }

  function expectPage(page: number, size: number): TestRequest {
    return http.expectOne(
      (r) =>
        r.url === '/api/quotes' &&
        r.params.get('page') === String(page) &&
        r.params.get('size') === String(size),
    );
  }

  function many(count: number, from = 1): ReturnType<typeof quote>[] {
    return Array.from({ length: count }, (_, i) => quote(from + i));
  }

  async function stable(): Promise<void> {
    await harness.fixture.whenStable();
  }

  it('loads page 1 with the default size 20 and disables Previous on page 1', async () => {
    await harness.navigateByUrl('/');
    expectPage(1, 20).flush(many(20));
    await stable();

    expect(button('Previous').disabled).toBe(true);
    expect(button('Next').disabled).toBe(false);
    expect(root().querySelector('.page-number')?.textContent?.trim()).toBe('Page 1');
  });

  it('disables Next when the page has fewer items than the page size', async () => {
    await harness.navigateByUrl('/?page=1&size=10');
    expectPage(1, 10).flush(many(3));
    await stable();

    expect(button('Next').disabled).toBe(true);
  });

  it('Next and Previous move through pages and are reflected in the URL', async () => {
    await harness.navigateByUrl('/?page=1&size=10');
    expectPage(1, 10).flush(many(10));
    await stable();

    button('Next').click();
    await stable();
    expect(router.url).toBe('/?page=2&size=10');
    expectPage(2, 10).flush(many(10, 11));
    await stable();
    expect(root().querySelector('.page-number')?.textContent?.trim()).toBe('Page 2');
    expect(button('Previous').disabled).toBe(false);

    button('Previous').click();
    await stable();
    expect(router.url).toBe('/?page=1&size=10');
    expectPage(1, 10).flush(many(10));
  });

  it('changing the page size resets to page 1', async () => {
    await harness.navigateByUrl('/?page=3&size=10');
    expectPage(3, 10).flush(many(10, 21));
    await stable();

    const select = root().querySelector<HTMLSelectElement>('.size select');
    if (!select) throw new Error('page-size select missing');
    expect(select.value).toBe('10');
    select.value = '50';
    select.dispatchEvent(new Event('change'));
    await stable();

    expect(router.url).toBe('/?page=1&size=50');
    expectPage(1, 50).flush(many(50));
    await stable();
    expect(root().querySelector('.page-number')?.textContent?.trim()).toBe('Page 1');
  });

  it('an empty page after page 1 shows "No more quotes" and disables Next', async () => {
    await harness.navigateByUrl('/?page=4&size=10');
    expectPage(4, 10).flush([]);
    await stable();

    expect(root().textContent).toContain('No more quotes.');
    expect(button('Next').disabled).toBe(true);
    expect(button('Previous').disabled).toBe(false);
  });

  it('a slow response for an older page cannot overwrite the newer page (switchMap)', async () => {
    await harness.navigateByUrl('/?page=2&size=10');
    const slow = expectPage(2, 10);

    await harness.navigateByUrl('/?page=3&size=10');
    expectPage(3, 10).flush([quote(31, { text: 'From page 3' })]);
    await stable();

    expect(slow.cancelled).toBe(true);
    expect(root().querySelector('.grid')?.textContent).toContain('From page 3');
  });
});

describe('page and size query params', () => {
  it.each([
    [undefined, 1],
    ['3', 3],
    // 0 and negatives go to the API, which answers 400 with its own page message.
    ['0', 0],
    ['-2', -2],
    ['abc', 1],
    ['2.5', 1],
  ])('page %s -> %s', (value: string | undefined, expected: number) => {
    expect(parsePage(value)).toBe(expected);
  });

  it.each([
    [undefined, 20],
    ['10', 10],
    ['50', 50],
    ['37', 20],
    ['1000', 20],
  ])('size %s -> %s', (value: string | undefined, expected: number) => {
    expect(parseSize(value)).toBe(expected);
  });
});
