import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
import { AuthService } from '../auth/auth.service';
import {
  COLLECTION_NOT_FOUND_MESSAGE,
  COLLECTIONS_LOGIN_MESSAGE,
  CollectionDetail,
  CollectionView,
  NAME_MESSAGE,
} from '../collections/collection';
import { NO_COLLECTIONS_MESSAGE } from '../collections/add-to-collection.component';
import { appInterceptors } from '../http/interceptors';
import { RETRY_CONFIG } from '../http/retry.interceptor';
import { fakeJwt } from '../testing/test-jwt';
import { quote } from '../testing/test-quotes';
import { REMOVED_MESSAGE } from './collection-page.component';

const problem = (status: number, body: object) => ({
  status,
  statusText: String(status),
  headers: { 'Content-Type': 'application/problem+json' },
  body: { status, ...body },
});

function view(id: number, name: string, quotes: CollectionView['quotes']): CollectionView {
  return { id, name, quotes, quoteCount: quotes.length };
}

const STOICS_VIEW = view(7, 'Stoics', [
  {
    quoteId: 1,
    text: 'Waste no more time.',
    author: 'Marcus Aurelius',
    addedAt: '2026-12-01T10:00:00Z',
  },
  {
    quoteId: 2,
    text: 'We suffer more in imagination.',
    author: 'Seneca',
    addedAt: '2026-12-02T09:30:00Z',
  },
]);

describe('Collections (real routes, real interceptors)', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let auth: AuthService;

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
    auth = TestBed.inject(AuthService);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  const root = () => harness.routeNativeElement as HTMLElement;

  async function stable(): Promise<void> {
    await harness.fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  function logIn(sub = '42'): void {
    auth.login('me@example.com', 'pw').subscribe();
    http.expectOne('/api/auth/login').flush({
      access_token: fakeJwt({ sub, email: 'me@example.com' }),
      refresh_token: 'refresh-1',
      expires_in: 3600,
    });
  }

  async function open(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await stable();
  }

  function type(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function choose(select: HTMLSelectElement, value: string): void {
    select.value = value;
    select.dispatchEvent(new Event('change'));
  }

  function respond(req: TestRequest, r: ReturnType<typeof problem>): void {
    req.flush(r.body, { status: r.status, statusText: r.statusText, headers: r.headers });
  }

  describe('/collections', () => {
    it('is guarded: logged out goes to /login and nothing is requested', async () => {
      await open('/collections');
      expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fcollections');
      http.expectNone((r) => r.url.startsWith('/api/collections'));
    });

    it('lists MY collections from GET /api/collections, with links and live quote counts', async () => {
      logIn();
      await open('/collections');
      const req = http.expectOne('/api/collections');
      expect(req.request.method).toBe('GET');
      expect(req.request.headers.get('Authorization')).toMatch(/^Bearer /);
      req.flush([
        { id: 9, name: 'Poets', quoteCount: 0 },
        { id: 7, name: 'Stoics', quoteCount: 1 },
      ]);
      await stable();

      const items = [...root().querySelectorAll('.list li')];
      expect(items.map((li) => li.querySelector('a')?.textContent?.trim())).toEqual([
        'Poets',
        'Stoics',
      ]);
      expect(items.map((li) => li.querySelector('.count')?.textContent?.trim())).toEqual([
        '0 quotes',
        '1 quote',
      ]);
      expect(items[1].querySelector('a')?.getAttribute('href')).toBe('/collections/7');
    });

    it('shows an empty state', async () => {
      logIn();
      await open('/collections');
      http.expectOne('/api/collections').flush([]);
      await stable();
      expect(root().textContent).toContain('No collections yet.');
    });

    it('a 401 whose refresh fails shows the log-in message and ends the session', async () => {
      logIn();
      await open('/collections');
      http.expectOne('/api/collections').flush(null, { status: 401, statusText: 'Unauthorized' });
      http.expectOne('/api/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
      await stable();
      expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        COLLECTIONS_LOGIN_MESSAGE,
      );
      expect(auth.isLoggedIn()).toBe(false);
    });

    describe('New collection', () => {
      beforeEach(async () => {
        logIn();
        await open('/collections');
        http.expectOne('/api/collections').flush([{ id: 7, name: 'Stoics', quoteCount: 1 }]);
        await stable();
      });

      const input = () => root().querySelector<HTMLInputElement>('#collection-name')!;
      const submit = async () => {
        root().querySelector<HTMLButtonElement>('form.new button[type="submit"]')!.click();
        await stable();
      };

      it.each(['', 'ab', '   ab   ', 'x'.repeat(81)])(
        'name %j breaks the server rule (3-80 after trimming): message, no request',
        async (name) => {
          type(input(), name);
          await submit();
          expect(root().querySelector('#collection-name-error')?.textContent?.trim()).toBe(
            NAME_MESSAGE,
          );
          expect(input().getAttribute('aria-invalid')).toBe('true');
          http.expectNone((r) => r.method === 'POST');
        },
      );

      it('POSTs { name } trimmed, without ownerId, and shows the new collection first', async () => {
        type(input(), '  Poets  ');
        await submit();
        const req = http.expectOne((r) => r.method === 'POST' && r.url === '/api/collections');
        expect(req.request.body).toEqual({ name: 'Poets' });
        const created: CollectionDetail = { id: 9, name: 'Poets', ownerId: '42', items: [] };
        req.flush(created, { status: 201, statusText: 'Created' });
        await stable();

        expect(root().querySelector('.success')?.textContent?.trim()).toBe('Created “Poets”.');
        expect([...root().querySelectorAll('.list a')].map((a) => a.textContent?.trim())).toEqual([
          'Poets',
          'Stoics',
        ]);
        expect(input().value).toBe('');
      });

      it("shows the server's errors.name like a local one", async () => {
        type(input(), 'Valid name');
        await submit();
        respond(
          http.expectOne((r) => r.method === 'POST'),
          problem(400, {
            title: 'Validation',
            errors: { name: ['name must be 3-80 characters.'] },
          }),
        );
        await stable();
        expect(root().querySelector('#collection-name-error')?.textContent?.trim()).toBe(
          'name must be 3-80 characters.',
        );
      });

      it('a 403 (token without collections.write) is a friendly form error', async () => {
        type(input(), 'Valid name');
        await submit();
        http
          .expectOne((r) => r.method === 'POST')
          .flush(null, { status: 403, statusText: 'Forbidden' });
        await stable();
        expect(root().querySelector('form.new [role="alert"]')?.textContent?.trim()).toBe(
          'Your account is not allowed to change collections.',
        );
      });
    });
  });

  describe('/collections/:id', () => {
    beforeEach(() => logIn());

    const titles = () =>
      [...root().querySelectorAll('.quotes blockquote')].map((b) => b.textContent?.trim());
    const radio = (value: string) =>
      root().querySelector<HTMLInputElement>(`.source input[value="${value}"]`)!;

    it('reads GET /{id}/view (EF) by default: name, count, quotes, added date', async () => {
      await open('/collections/7');
      http.expectOne('/api/collections/7/view').flush(STOICS_VIEW);
      await stable();

      expect(root().querySelector('h2')?.textContent?.trim()).toBe('Stoics');
      expect(root().querySelector('.subtitle')?.textContent?.trim()).toBe('2 quotes');
      expect(titles()).toEqual(['Waste no more time.', 'We suffer more in imagination.']);
      expect(root().querySelector('.quotes time')?.getAttribute('datetime')).toBe(
        '2026-12-01T10:00:00Z',
      );
      expect(radio('ef').checked).toBe(true);
      expect(root().querySelector('.endpoint')?.textContent).toContain('/view');
    });

    it('the Data source switch reads the same screen from Dapper, then from the entities', async () => {
      await open('/collections/7');
      http.expectOne('/api/collections/7/view').flush(STOICS_VIEW);
      await stable();
      const ef = titles();

      radio('dapper').click();
      await stable();
      http.expectOne('/api/collections/7/view-dapper').flush(STOICS_VIEW);
      await stable();
      expect(titles()).toEqual(ef);
      expect(root().querySelector('.endpoint')?.textContent).toContain('/view-dapper');

      radio('entities').click();
      await stable();
      const detail: CollectionDetail = {
        id: 7,
        name: 'Stoics',
        ownerId: '42',
        // Out of order, and quote 3 was soft-deleted since (GET /quotes skips it).
        items: [
          { quoteId: 2, addedAt: '2026-12-02T09:30:00Z' },
          { quoteId: 3, addedAt: '2026-12-03T00:00:00Z' },
          { quoteId: 1, addedAt: '2026-12-01T10:00:00Z' },
        ],
      };
      http.expectOne('/api/collections/7').flush(detail);
      http
        .expectOne('/api/collections/7/quotes')
        .flush([
          quote(2, { text: 'We suffer more in imagination.', author: 'Seneca' }),
          quote(1, { text: 'Waste no more time.', author: 'Marcus Aurelius' }),
        ]);
      await stable();
      expect(titles()).toEqual(ef);
      expect(root().querySelector('.subtitle')?.textContent?.trim()).toBe('2 quotes');
    });

    it('switching source while a request is in flight cancels it (only the newest answer is shown)', async () => {
      await open('/collections/7');
      const slow = http.expectOne('/api/collections/7/view');
      radio('dapper').click();
      await stable();
      expect(slow.cancelled).toBe(true);
      http.expectOne('/api/collections/7/view-dapper').flush(STOICS_VIEW);
    });

    it('Remove sends DELETE /{id}/items/{quoteId}, hides it at once, then reloads', async () => {
      await open('/collections/7');
      http.expectOne('/api/collections/7/view').flush(STOICS_VIEW);
      await stable();

      root().querySelectorAll<HTMLButtonElement>('.remove')[0].click();
      await stable();
      const del = http.expectOne('/api/collections/7/items/1');
      expect(del.request.method).toBe('DELETE');
      expect(root().querySelectorAll<HTMLButtonElement>('.remove')[0].disabled).toBe(true);
      del.flush(null, { status: 204, statusText: 'No Content' });
      await stable();

      expect(titles()).toEqual(['We suffer more in imagination.']);
      expect(root().querySelector('.status')?.textContent?.trim()).toBe(REMOVED_MESSAGE);
      http.expectOne('/api/collections/7/view').flush(view(7, 'Stoics', [STOICS_VIEW.quotes[1]]));
      await stable();
      expect(titles()).toEqual(['We suffer more in imagination.']);
    });

    it('Remove that answers 404 (already removed elsewhere) reloads instead of showing an error', async () => {
      await open('/collections/7');
      http.expectOne('/api/collections/7/view').flush(STOICS_VIEW);
      await stable();
      root().querySelectorAll<HTMLButtonElement>('.remove')[1].click();
      await stable();
      http
        .expectOne('/api/collections/7/items/2')
        .flush(null, { status: 404, statusText: 'Not Found' });
      await stable();
      expect(root().querySelector('.action-error')).toBeNull();
      http.expectOne('/api/collections/7/view').flush(view(7, 'Stoics', [STOICS_VIEW.quotes[0]]));
    });

    it("someone else's (or a missing) collection: the API's 404 becomes a friendly message", async () => {
      await open('/collections/8');
      http
        .expectOne('/api/collections/8/view')
        .flush(null, { status: 404, statusText: 'Not Found' });
      await stable();
      expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        COLLECTION_NOT_FOUND_MESSAGE,
      );
    });

    it.each(['abc', '0', '2147483648'])('id %s is invalid: message and no request', async (id) => {
      await open(`/collections/${id}`);
      expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        `"${id}" is not a valid collection id.`,
      );
      http.expectNone((r) => r.url.startsWith('/api/collections'));
    });
  });

  describe('Add to collection (Home card and preview)', () => {
    async function home(sub?: string): Promise<void> {
      if (sub) logIn(sub);
      await open('/');
      http.expectOne((r) => r.url === '/api/quotes').flush([quote(1), quote(2)]);
      await stable();
    }

    const card = (i: number) => root().querySelectorAll<HTMLElement>('app-quote-card')[i];
    const picker = (i: number) => card(i).querySelector<HTMLElement>('app-add-to-collection')!;

    async function openPicker(
      i: number,
      collections = [{ id: 7, name: 'Stoics', quoteCount: 0 }],
    ): Promise<void> {
      picker(i).querySelector<HTMLButtonElement>('button.add')!.click();
      await stable();
      http.expectOne('/api/collections').flush(collections);
      await stable();
    }

    const addButton = (i: number) =>
      picker(i).querySelector<HTMLButtonElement>('button[type="submit"]')!;

    it('is not shown when logged out', async () => {
      await home();
      expect(root().querySelectorAll('app-add-to-collection')).toHaveLength(0);
    });

    it('pick one of MY collections, then POST /{id}/items { quoteId }', async () => {
      await home('42');
      await openPicker(1);
      expect(addButton(1).disabled).toBe(true); // nothing chosen yet

      choose(picker(1).querySelector('select')!, '7');
      await stable();
      http
        .expectOne('/api/collections/7')
        .flush({ id: 7, name: 'Stoics', ownerId: '42', items: [] });
      await stable();
      expect(addButton(1).disabled).toBe(false);

      addButton(1).click();
      await stable();
      const req = http.expectOne(
        (r) => r.method === 'POST' && r.url === '/api/collections/7/items',
      );
      expect(req.request.body).toEqual({ quoteId: 2 });
      req.flush({
        id: 7,
        name: 'Stoics',
        ownerId: '42',
        items: [{ quoteId: 2, addedAt: '2026-12-24T10:00:00Z' }],
      });
      await stable();
      expect(picker(1).querySelector('[role="status"]')?.textContent?.trim()).toBe(
        'Added to “Stoics”.',
      );
      expect(picker(1).querySelector('select')).toBeNull(); // closed again
    });

    it('a collection that already holds the quote: Add stays disabled, with a note', async () => {
      await home('42');
      await openPicker(0);
      choose(picker(0).querySelector('select')!, '7');
      await stable();
      http
        .expectOne('/api/collections/7')
        .flush({
          id: 7,
          name: 'Stoics',
          ownerId: '42',
          items: [{ quoteId: 1, addedAt: '2026-12-01T00:00:00Z' }],
        });
      await stable();
      expect(addButton(0).disabled).toBe(true);
      expect(picker(0).querySelector('[role="status"]')?.textContent?.trim()).toBe(
        'Already in “Stoics”.',
      );
      http.expectNone((r) => r.method === 'POST');
    });

    it('duplicate add rejected by the server (domain rule, 400 errors.quoteId) -> friendly message', async () => {
      await home('42');
      await openPicker(0);
      choose(picker(0).querySelector('select')!, '7');
      await stable();
      http
        .expectOne('/api/collections/7')
        .flush({ id: 7, name: 'Stoics', ownerId: '42', items: [] });
      await stable();
      addButton(0).click();
      await stable();
      respond(
        http.expectOne((r) => r.method === 'POST'),
        problem(400, {
          title: 'Validation',
          errors: { quoteId: ['Quote 1 is already in this collection.'] },
        }),
      );
      await stable();
      expect(picker(0).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        'This quote is already in “Stoics”.',
      );
      expect(addButton(0).disabled).toBe(true);
    });

    it('no collections yet: says where to create one', async () => {
      await home('42');
      await openPicker(0, []);
      expect(picker(0).querySelector('[role="status"]')?.textContent?.trim()).toBe(
        NO_COLLECTIONS_MESSAGE,
      );
      expect(picker(0).querySelector('select')?.disabled).toBe(true);
    });

    it('is in the preview modal too', async () => {
      await home('42');
      card(0).querySelector<HTMLButtonElement>('button.open')!.click();
      await stable();
      expect(
        root().querySelector('[role="dialog"] app-add-to-collection button.add'),
      ).not.toBeNull();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await stable();
    });
  });
});
