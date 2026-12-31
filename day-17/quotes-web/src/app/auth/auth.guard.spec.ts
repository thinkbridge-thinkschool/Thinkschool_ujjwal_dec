import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Route,
  Router,
  RouterStateSnapshot,
  UrlSegment,
  UrlTree,
  provideRouter,
  withComponentInputBinding,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
import { authGuard, authMatchGuard } from './auth.guard';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { safeReturnUrl } from './return-url';

describe('authGuard on the real routes', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter(routes, withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  function logIn(): void {
    TestBed.inject(AuthService).login('ada@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 't', refresh_token: 'r', expires_in: 3600 });
  }

  it.each(['/quotes/new', '/quotes/new/reactive'])(
    'redirects %s to /login with a returnUrl when logged out',
    async (url: string) => {
      await harness.navigateByUrl(url);
      expect(router.url).toBe(`/login?returnUrl=${encodeURIComponent(url)}`);
      expect(harness.routeNativeElement?.querySelector('#login-email')).not.toBeNull();
    },
  );

  it('lets a logged-in user open /quotes/new', async () => {
    logIn();
    await harness.navigateByUrl('/quotes/new');
    expect(router.url).toBe('/quotes/new');
    expect(harness.routeNativeElement?.querySelector('#quote-author')).not.toBeNull();
  });

  it('a logged-out visitor can open /register', async () => {
    await harness.navigateByUrl('/register');
    expect(router.url).toBe('/register');
    expect(harness.routeNativeElement?.querySelector('#register-email')).not.toBeNull();
  });

  it('a logged-in user who opens /register is sent home', async () => {
    logIn();
    await harness.navigateByUrl('/register');
    expect(router.url).toBe('/');
    expect(harness.routeNativeElement?.querySelector('#register-email')).toBeNull();
    // Home loads its first page of quotes; answer it so verify() passes.
    http.match((r) => r.url.startsWith('/api/quotes')).forEach((r) => r.flush([]));
  });

  it('login page links to /register, and register links back to /login', async () => {
    await harness.navigateByUrl('/login');
    const create =
      harness.routeNativeElement?.querySelector<HTMLAnchorElement>('a[href="/register"]');
    expect(create?.textContent?.trim()).toBe('Create an account');

    await harness.navigateByUrl('/register');
    const back = harness.routeNativeElement?.querySelector<HTMLAnchorElement>('a[href="/login"]');
    expect(back?.textContent?.trim()).toBe('Log in');
    expect(back?.parentElement?.textContent).toContain('Already have an account?');
  });

  it('goes back to the returnUrl after logging in', async () => {
    await harness.navigateByUrl('/quotes/new/reactive');
    expect(router.url).toContain('/login');

    logIn();
    await harness.fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();

    expect(router.url).toBe('/quotes/new/reactive');
    expect(harness.routeNativeElement?.querySelector('#rf-quote-author')).not.toBeNull();
  });
});

describe('authGuard and authMatchGuard (unit)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function logIn(): void {
    TestBed.inject(AuthService).login('ada@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 't', refresh_token: 'r', expires_in: 3600 });
  }

  const runActivate = (url: string) =>
    TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
  const runMatch = (path: string) =>
    TestBed.runInInjectionContext(() =>
      authMatchGuard(
        { path } as Route,
        path.split('/').map((p) => new UrlSegment(p, {})),
      ),
    );
  const serialize = (result: unknown) => TestBed.inject(Router).serializeUrl(result as UrlTree);

  it('canActivate, logged out: UrlTree to /login with returnUrl', () => {
    const result = runActivate('/quotes/new');
    expect(result).toBeInstanceOf(UrlTree);
    expect(serialize(result)).toBe('/login?returnUrl=%2Fquotes%2Fnew');
  });

  it('canActivate, logged in: true', () => {
    logIn();
    expect(runActivate('/quotes/new')).toBe(true);
  });

  it('canMatch, logged out: UrlTree to /login with returnUrl (never false)', () => {
    const result = runMatch('quotes/new/reactive');
    expect(result).toBeInstanceOf(UrlTree);
    expect(serialize(result)).toBe('/login?returnUrl=%2Fquotes%2Fnew%2Freactive');
  });

  it('canMatch, logged in: true', () => {
    logIn();
    expect(runMatch('quotes/new')).toBe(true);
  });
});

describe('canMatch keeps the guarded chunk from loading', () => {
  let harness: RouterTestingHarness;
  let router: Router;
  let http: HttpTestingController;
  let loadCreatePage: ReturnType<typeof vi.fn<NonNullable<Route['loadComponent']>>>;

  beforeEach(async () => {
    // Fresh Route objects: the router caches a loaded component on the Route
    // itself, so reusing `routes` would hide whether loadComponent ran.
    const fresh: Route[] = routes.map((r) => {
      const { loadComponent } = r;
      if (r.path !== 'quotes/new' || !loadComponent) return { ...r };
      loadCreatePage = vi.fn<NonNullable<Route['loadComponent']>>(() => loadComponent());
      return { ...r, loadComponent: loadCreatePage };
    });
    for (const r of fresh) delete (r as { _loadedComponent?: unknown })._loadedComponent;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(fresh, withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  it('logged out: loadComponent is never called, and the redirect keeps the query in returnUrl', async () => {
    await harness.navigateByUrl('/quotes/new?from=nav');
    expect(loadCreatePage).not.toHaveBeenCalled();
    expect(router.url).toBe(`/login?returnUrl=${encodeURIComponent('/quotes/new?from=nav')}`);
  });

  it('logged in: the chunk is loaded and the page opens', async () => {
    TestBed.inject(AuthService).login('ada@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: 't', refresh_token: 'r', expires_in: 3600 });
    await harness.navigateByUrl('/quotes/new');
    expect(loadCreatePage).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/quotes/new');
  });
});

describe('safeReturnUrl', () => {
  it.each([
    ['/quotes/new', '/quotes/new'],
    ['/?page=2&size=20', '/?page=2&size=20'],
    [undefined, '/'],
    ['', '/'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
  ])('%s -> %s', (input: string | undefined, expected: string) => {
    expect(safeReturnUrl(input)).toBe(expected);
  });
});
