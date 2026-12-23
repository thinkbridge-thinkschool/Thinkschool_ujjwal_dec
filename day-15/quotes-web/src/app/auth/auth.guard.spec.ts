import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from '../app.routes';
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
    http.expectOne('/api/auth/login').flush({ access_token: 't', refresh_token: 'r', expires_in: 3600 });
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
