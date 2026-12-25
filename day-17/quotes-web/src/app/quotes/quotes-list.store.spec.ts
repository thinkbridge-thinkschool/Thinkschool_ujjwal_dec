import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { isSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { AppError, NOT_FOUND_MESSAGE } from '../http/app-error';
import { appInterceptors } from '../http/interceptors';
import { quote } from '../testing/test-quotes';
import { Quote } from './quote';
import { QuoteService } from './quote.service';
import {
  DELETED_MESSAGE,
  DELETE_FORBIDDEN_MESSAGE,
  DELETE_LOGIN_MESSAGE,
  QuotesListStore,
} from './quotes-list.store';

const asUtc = (q: Quote): Quote => ({ ...q, createdAt: `${q.createdAt}Z` });
const ids = (store: QuotesListStore) => store.items().map((q) => q.id);

describe('QuotesListStore (HttpTestingController, real interceptors)', () => {
  let store: QuotesListStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors(appInterceptors)),
        provideHttpClientTesting(),
        provideRouter([]),
        QuotesListStore,
      ],
    });
    store = TestBed.inject(QuotesListStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function pageRequests(page: number, size: number): TestRequest[] {
    return http.match(
      (r) =>
        r.method === 'GET' &&
        r.url === '/api/quotes' &&
        r.params.get('page') === String(page) &&
        r.params.get('size') === String(size),
    );
  }

  /** The one open (not cancelled) GET for this page. */
  function expectPage(page: number, size: number): TestRequest {
    const open = pageRequests(page, size).filter((r) => !r.cancelled);
    expect(open).toHaveLength(1);
    return open[0];
  }

  function expectDelete(id: number): TestRequest {
    return http.expectOne((r) => r.method === 'DELETE' && r.url === `/api/quotes/${id}`);
  }

  function loaded(page: number, size: number, quotes: Quote[]): void {
    store.load(page, size);
    expectPage(page, size).flush(quotes);
  }

  const noContent = { status: 204, statusText: 'No Content' };

  describe('loading', () => {
    it('idle -> loading -> loaded', () => {
      expect(store.status()).toBe('idle');

      store.load(1, 10);
      expect(store.status()).toBe('loading');
      expect(store.page()).toBe(1);
      expect(store.size()).toBe(10);
      expect(store.items()).toEqual([]);

      expectPage(1, 10).flush([quote(3), quote(2), quote(1)]);
      expect(store.status()).toBe('loaded');
      expect(store.items()).toEqual([quote(3), quote(2), quote(1)].map(asUtc));
      expect(store.error()).toBeNull();
    });

    it('error -> keeps the AppError (ValidationProblemDetails for page=0)', () => {
      store.load(0, 10);
      expectPage(0, 10).flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { page: ['page must be 1 or greater.'] },
        },
        {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );

      expect(store.status()).toBe('error');
      const error = store.error();
      expect(error).toBeInstanceOf(AppError);
      expect(error?.kind).toBe('validation');
      expect(error?.status).toBe(400);
      expect(error?.fieldError('page')).toBe('page must be 1 or greater.');
      expect(store.items()).toEqual([]);
    });

    it('Try again (reload) after an error loads the same page again', () => {
      store.load(2, 10);
      expectPage(2, 10).flush(null, { status: 404, statusText: 'Not Found' });
      expect(store.status()).toBe('error');

      store.reload();
      expect(store.status()).toBe('loading');
      expectPage(2, 10).flush([quote(5)]);
      expect(store.status()).toBe('loaded');
      expect(store.error()).toBeNull();
    });

    it('empty page 1: isEmpty, not past the end', () => {
      loaded(1, 10, []);
      expect(store.isEmpty()).toBe(true);
      expect(store.pastTheEnd()).toBe(false);
      expect(store.hasNext()).toBe(false);
    });

    it('empty page after page 1: pastTheEnd', () => {
      loaded(4, 10, []);
      expect(store.isEmpty()).toBe(true);
      expect(store.pastTheEnd()).toBe(true);
      expect(store.hasPrev()).toBe(true);
    });

    it('hasNext only when the page came back full (the API has no total); hasPrev after page 1', () => {
      loaded(1, 2, [quote(9), quote(8)]);
      expect(store.hasNext()).toBe(true);
      expect(store.hasPrev()).toBe(false);

      loaded(2, 2, [quote(7)]);
      expect(store.hasNext()).toBe(false);
      expect(store.hasPrev()).toBe(true);
    });

    it('a page already in the cache renders at once, and is still refreshed from the API', () => {
      loaded(1, 10, [quote(1)]);
      loaded(2, 10, [quote(2)]);

      store.load(1, 10);
      expect(store.status()).toBe('loaded');
      expect(ids(store)).toEqual([1]);
      expectPage(1, 10).flush([quote(11), quote(1)]);
      expect(ids(store)).toEqual([11, 1]);
    });
  });

  describe('search', () => {
    beforeEach(() =>
      loaded(1, 10, [
        quote(1, { author: 'Mark Twain', text: 'The secret of getting ahead is getting started.' }),
        quote(2, { author: 'Ada Lovelace', text: 'Imagination is the Discovering Faculty.' }),
        quote(3, {
          author: 'Grace Hopper',
          text: 'The most dangerous phrase is: we have always done it this way.',
        }),
      ]),
    );

    it('filters the current page by author or text, ignoring case and outer spaces', () => {
      store.setSearch('  twain ');
      expect(store.filtered().map((q) => q.id)).toEqual([1]);

      store.setSearch('THE');
      expect(store.filtered().map((q) => q.id)).toEqual([1, 2, 3]);

      store.setSearch('dangerous');
      expect(store.filtered().map((q) => q.id)).toEqual([3]);
    });

    it('no match -> empty filtered list, but the page is not "empty"', () => {
      store.setSearch('nobody');
      expect(store.filtered()).toEqual([]);
      expect(store.isEmpty()).toBe(false);
    });

    it('an empty search shows the whole page and sends no request', () => {
      store.setSearch('x');
      store.setSearch('');
      expect(store.filtered()).toHaveLength(3);
      http.expectNone(() => true);
    });
  });

  describe('concurrency', () => {
    it('(a) a newer load wins: the older request is cancelled and never applied', () => {
      store.load(1, 10);
      const older = expectPage(1, 10);
      store.load(2, 10);
      const newer = expectPage(2, 10);

      expect(older.cancelled).toBe(true);
      newer.flush([quote(20)]);

      expect(store.page()).toBe(2);
      expect(ids(store)).toEqual([20]);
      // A cancelled request cannot answer any more.
      expect(() => older.flush([quote(10)])).toThrow(/cancelled/);
      expect(ids(store)).toEqual([20]);
    });

    it('(b) a delete that finishes while a page load is in flight is kept', async () => {
      loaded(1, 10, [quote(3), quote(2), quote(1)]);

      store.reload(); // e.g. Try again / a refresh: still in flight below
      const inFlight = expectPage(1, 10);
      expect(ids(store)).toEqual([3, 2, 1]); // a refresh keeps the page visible

      const done = store.deleteQuote(2);
      expectDelete(2).flush(null, noContent);
      const result = await done;

      expect(result?.outcome).toBe('deleted');
      expect(ids(store)).toEqual([3, 1]); // gone at once
      // The older load (which could still contain quote 2) was replaced by a newer one.
      expect(inFlight.cancelled).toBe(true);
      expectPage(1, 10).flush([quote(3), quote(1)]);
      expect(ids(store)).toEqual([3, 1]);
    });

    it('(c) two different ids are deleted in parallel and tracked separately', async () => {
      loaded(1, 10, [quote(3), quote(2), quote(1)]);

      const first = store.deleteQuote(1);
      const second = store.deleteQuote(2);
      expect([...store.pendingDeleteIds()].sort()).toEqual([1, 2]);
      expect(store.isDeleting(1)).toBe(true);

      const del1 = expectDelete(1);
      expectDelete(2).flush(null, noContent);
      expect([...store.pendingDeleteIds()]).toEqual([1]);
      expect(ids(store)).toEqual([3, 1]);

      del1.flush(null, noContent);
      expect(store.pendingDeleteIds().size).toBe(0);
      expect(ids(store)).toEqual([3]);
      expect((await first)?.ok).toBe(true);
      expect((await second)?.ok).toBe(true);

      // Each success reloads; only the newest reload is still open.
      expectPage(1, 10).flush([quote(3)]);
      expect(ids(store)).toEqual([3]);
    });

    it('(c) the same id twice sends ONE DELETE; the second call is ignored', async () => {
      loaded(1, 10, [quote(1)]);

      const first = store.deleteQuote(1);
      const second = store.deleteQuote(1);
      expect(await second).toBeNull();

      const requests = http.match((r) => r.method === 'DELETE');
      expect(requests).toHaveLength(1);
      requests[0].flush(null, noContent);
      expect((await first)?.message).toBe(DELETED_MESSAGE);
      expectPage(1, 10).flush([]);

      // Once finished, the id can be deleted again (the server would say 404).
      void store.deleteQuote(1);
      expectDelete(1).flush(null, { status: 404, statusText: 'Not Found' });
      expectPage(1, 10).flush([]);
    });
  });

  describe('delete 404 and the QuoteService cache', () => {
    const A = quote(3, { author: 'A' });
    const B = quote(2, { author: 'B' });
    const C = quote(1, { author: 'C' });

    it('a 404 on delete drops B from the screen AND from the cache before the reload answers', async () => {
      const quotes = TestBed.inject(QuoteService);
      loaded(1, 20, [A, B, C]);
      expect(quotes.cachedPage(1, 20)?.map((q) => q.id)).toEqual([3, 2, 1]);
      expect(quotes.cachedQuote(B.id)).toBeDefined();

      const done = store.deleteQuote(B.id);
      expectDelete(B.id).flush(
        { title: 'Not Found', status: 404 },
        {
          status: 404,
          statusText: 'Not Found',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
      await done;

      // The reload GET is in flight and NOT flushed yet.
      const reload = expectPage(1, 20);
      expect(ids(store)).not.toContain(B.id);
      expect(quotes.cachedQuote(B.id)).toBeUndefined();
      expect(quotes.cachedPage(1, 20)?.map((q) => q.id) ?? []).not.toContain(B.id);

      reload.flush([A, C]);
      expect(ids(store)).toEqual([3, 1]);
    });

    it.each([
      [401, 'Unauthorized'],
      [403, 'Forbidden'],
    ])(
      'a %s on delete keeps B on screen and leaves the cache unchanged',
      async (status, statusText) => {
        const quotes = TestBed.inject(QuoteService);
        loaded(1, 20, [A, B, C]);
        const pageBefore = quotes.cachedPage(1, 20);
        const quoteBefore = quotes.cachedQuote(B.id);

        const done = store.deleteQuote(B.id);
        expectDelete(B.id).flush(
          { title: statusText, status },
          { status, statusText, headers: { 'Content-Type': 'application/problem+json' } },
        );
        await done;

        expect(ids(store)).toEqual([3, 2, 1]);
        expect(quotes.cachedQuote(B.id)).toBe(quoteBefore);
        expect(quotes.cachedPage(1, 20)).toBe(pageBefore);
        http.expectNone((r) => r.url === '/api/quotes');
      },
    );

    it('after a 404, opening page 1 again never shows B from the cache', async () => {
      const quotes = TestBed.inject(QuoteService);
      loaded(1, 20, [A, B, C]);
      const done = store.deleteQuote(B.id);
      expectDelete(B.id).flush(null, { status: 404, statusText: 'Not Found' });
      await done;
      const reload = expectPage(1, 20);

      // Go to page 2 and back to page 1 before the reload answers.
      store.load(2, 20);
      expect(reload.cancelled).toBe(true);
      store.load(1, 20);
      const [page2] = pageRequests(2, 20);
      expect(page2.cancelled).toBe(true);
      expect(ids(store)).not.toContain(B.id);
      expect(store.status()).toBe('loading'); // nothing cached for page 1 any more
      expectPage(1, 20).flush([A, C]);
      expect(quotes.cachedPage(1, 20)?.map((q) => q.id)).toEqual([3, 1]);
    });
  });

  describe('delete results (d)', () => {
    beforeEach(() => loaded(1, 10, [quote(2), quote(1)]));

    it('204 -> removed, "Quote deleted.", page reloaded', async () => {
      const done = store.deleteQuote(2);
      expectDelete(2).flush(null, noContent);

      expect(await done).toEqual({ id: 2, outcome: 'deleted', ok: true, message: DELETED_MESSAGE });
      expect(store.lastDeleteResult()?.ok).toBe(true);
      expect(ids(store)).toEqual([1]);
      expectPage(1, 10).flush([quote(1)]);
    });

    it('404 (already gone) -> removed from the list and the page is reloaded', async () => {
      const done = store.deleteQuote(2);
      expectDelete(2).flush(null, { status: 404, statusText: 'Not Found' });

      expect(await done).toEqual({
        id: 2,
        outcome: 'not-found',
        ok: false,
        message: NOT_FOUND_MESSAGE,
      });
      expect(ids(store)).toEqual([1]);
      expectPage(1, 10).flush([quote(1)]);
      expect(ids(store)).toEqual([1]);
    });

    it('403 -> the quote stays, the forbidden message, no reload, still logged in', async () => {
      const auth = TestBed.inject(AuthService);
      const logout = vi.spyOn(auth, 'logout');
      const done = store.deleteQuote(2);
      expectDelete(2).flush(
        { title: 'Forbidden', status: 403 },
        {
          status: 403,
          statusText: 'Forbidden',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );

      expect(await done).toEqual({
        id: 2,
        outcome: 'forbidden',
        ok: false,
        message: DELETE_FORBIDDEN_MESSAGE,
      });
      expect(ids(store)).toEqual([2, 1]);
      expect(logout).not.toHaveBeenCalled();
      http.expectNone((r) => r.url === '/api/quotes');
    });

    it('401 -> the quote stays, the log-in message, and the user is logged out', async () => {
      const logout = vi.spyOn(TestBed.inject(AuthService), 'logout');
      const done = store.deleteQuote(2);
      expectDelete(2).flush(null, { status: 401, statusText: 'Unauthorized' });

      expect((await done)?.message).toBe(DELETE_LOGIN_MESSAGE);
      expect(ids(store)).toEqual([2, 1]);
      expect(logout).toHaveBeenCalledOnce();
      http.expectNone((r) => r.url === '/api/quotes');
    });

    it('dismissDeleteResult clears the message', async () => {
      const done = store.deleteQuote(2);
      expectDelete(2).flush(null, { status: 403, statusText: 'Forbidden' });
      await done;
      store.dismissDeleteResult();
      expect(store.lastDeleteResult()).toBeNull();
    });
  });
});

describe('QuotesListStore with a controllable QuoteService (responses in any order)', () => {
  let store: QuotesListStore;
  let responses: Map<string, Subject<Quote[]>>;
  let deletes: Map<number, Subject<void>>;

  beforeEach(() => {
    responses = new Map();
    deletes = new Map();
    const fake: Partial<QuoteService> = {
      cachedPage: () => undefined,
      getQuotes: (page, size) => {
        const subject = new Subject<Quote[]>();
        responses.set(`${page}:${size}:${responses.size}`, subject);
        return subject;
      },
      deleteQuote: (id) => {
        const subject = new Subject<void>();
        deletes.set(id, subject);
        return subject;
      },
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: QuoteService, useValue: fake }, QuotesListStore],
    });
    store = TestBed.inject(QuotesListStore);
  });

  const answer = (subject: Subject<Quote[]> | Subject<void> | undefined, value?: Quote[]) => {
    (subject as Subject<unknown>).next(value);
    (subject as Subject<unknown>).complete();
  };

  it('(a) the older page answering LAST does not overwrite the newer page', () => {
    store.load(1, 10);
    store.load(2, 10);
    answer(responses.get('2:10:1'), [quote(20)]);
    answer(responses.get('1:10:0'), [quote(10)]); // old response arrives last

    expect(store.page()).toBe(2);
    expect(ids(store)).toEqual([20]);
  });

  it('(b) an older load answering AFTER a delete cannot bring the deleted quote back', async () => {
    store.load(1, 10);
    answer(responses.get('1:10:0'), [quote(2), quote(1)]);
    store.reload(); // in flight, and the server answered it before the delete
    const done = store.deleteQuote(2);
    answer(deletes.get(2));
    await done;

    answer(responses.get('1:10:1'), [quote(2), quote(1)]); // stale, arrives last
    expect(ids(store)).toEqual([1]);
    answer(responses.get('1:10:2'), [quote(1)]); // the reload after the delete
    expect(ids(store)).toEqual([1]);
  });

  it('a non-HTTP failure still ends in an AppError', () => {
    store.load(1, 10);
    responses.get('1:10:0')?.error(new Error('boom'));
    expect(store.status()).toBe('error');
    expect(store.error()).toBeInstanceOf(AppError);
  });
});

describe('QuotesListStore exposes no writable signal', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: QuoteService, useValue: { getQuotes: () => of([]) } },
        QuotesListStore,
      ],
    }),
  );

  it('every public signal is readonly at runtime', () => {
    const store = TestBed.inject(QuotesListStore);
    const signals = Object.entries(store).filter(([, value]) => isSignal(value));
    expect(signals.map(([key]) => key).sort()).toEqual(
      [
        'error',
        'filtered',
        'hasNext',
        'hasPrev',
        'isEmpty',
        'items',
        'lastDeleteResult',
        'page',
        'pastTheEnd',
        'pendingDeleteIds',
        'search',
        'size',
        'status',
      ].sort(),
    );
    for (const [key, value] of signals) {
      expect({ key, set: 'set' in value, update: 'update' in value }).toEqual({
        key,
        set: false,
        update: false,
      });
    }
  });

  it('and at type level (this function is only type-checked, never run)', () => {
    const typeCheckOnly = (store: QuotesListStore) => {
      // @ts-expect-error items is a Signal, not a WritableSignal
      store.items.set([]);
      // @ts-expect-error status is a Signal, not a WritableSignal
      store.status.set('loaded');
      // @ts-expect-error pendingDeleteIds is a Signal, not a WritableSignal
      store.pendingDeleteIds.update((s) => s);
      // @ts-expect-error filtered is computed
      store.filtered.set([]);
    };
    expect(typeCheckOnly).toBeTypeOf('function');
  });
});
