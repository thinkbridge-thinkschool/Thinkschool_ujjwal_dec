import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { appInterceptors } from '../http/interceptors';
import { AuthService, LOGOUT_TIMEOUT_MS } from './auth.service';

describe('AuthService', () => {
  let auth: AuthService;
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors(appInterceptors)), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    controller = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    controller.verify();
    vi.useRealTimers();
  });

  function logIn(): void {
    auth.login('me@example.test', 'pw').subscribe();
    controller
      .expectOne('/api/auth/login')
      .flush({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 60 });
  }

  it('login keeps both tokens in memory only', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    logIn();
    expect(auth.accessToken()).toBe('access-1');
    expect(auth.refreshToken()).toBe('refresh-1');
    expect(auth.email()).toBe('me@example.test');
    expect(setItem).not.toHaveBeenCalled();
  });

  describe('logout', () => {
    it('POSTs the refresh token to /api/auth/logout, THEN clears the session', async () => {
      logIn();
      const done = auth.logout();

      const req = controller.expectOne('/api/auth/logout');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({ refresh_token: 'refresh-1' });
      expect(auth.isLoggedIn()).toBe(true); // not before the call answered

      req.flush(null, { status: 204, statusText: 'No Content' });
      await done;
      expect(auth.isLoggedIn()).toBe(false);
      expect(auth.accessToken()).toBeNull();
      expect(auth.refreshToken()).toBeNull();
      expect(auth.email()).toBeNull();
    });

    it('clears the session even when the call fails (500)', async () => {
      logIn();
      const done = auth.logout();
      controller.expectOne('/api/auth/logout').flush(
        { title: 'boom', status: 500 },
        {
          status: 500,
          statusText: 'Server Error',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
      await done;
      expect(auth.isLoggedIn()).toBe(false);
    });

    it('clears the session even when the server cannot be reached (status 0)', async () => {
      logIn();
      const done = auth.logout();
      controller.expectOne('/api/auth/logout').error(new ProgressEvent('error'));
      await done;
      expect(auth.isLoggedIn()).toBe(false);
    });

    it(`clears the session after ${LOGOUT_TIMEOUT_MS} ms if the server does not answer`, async () => {
      logIn();
      vi.useFakeTimers();
      const done = auth.logout();
      const req = controller.expectOne('/api/auth/logout');

      vi.advanceTimersByTime(LOGOUT_TIMEOUT_MS - 1);
      expect(auth.isLoggedIn()).toBe(true);
      vi.advanceTimersByTime(1);
      await done;
      expect(auth.isLoggedIn()).toBe(false);
      expect(req.cancelled).toBe(true);
    });

    it('without a refresh token, clears at once and sends nothing', async () => {
      await auth.logout();
      controller.expectNone('/api/auth/logout');
      expect(auth.isLoggedIn()).toBe(false);
    });
  });

  describe('refresh', () => {
    it('stores the rotated pair and emits the new access token', () => {
      logIn();
      let emitted: string | undefined;
      auth.refresh().subscribe((t) => (emitted = t));
      controller
        .expectOne('/api/auth/refresh')
        .flush({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 60 });

      expect(emitted).toBe('access-2');
      expect(auth.accessToken()).toBe('access-2');
      expect(auth.refreshToken()).toBe('refresh-2');
      expect(auth.email()).toBe('me@example.test');
    });

    it('callers during a refresh share it; the next refresh after it is a new call', () => {
      logIn();
      auth.refresh().subscribe();
      auth.refresh().subscribe();
      const [only] = controller.match('/api/auth/refresh');
      expect(controller.match('/api/auth/refresh')).toHaveLength(0);
      only.flush({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 60 });

      auth.refresh().subscribe();
      const next = controller.expectOne('/api/auth/refresh');
      expect(next.request.body).toEqual({ refresh_token: 'refresh-2' });
      next.flush({ access_token: 'access-3', refresh_token: 'refresh-3', expires_in: 60 });
    });

    it('a failed refresh clears the session', () => {
      logIn();
      let failed = false;
      auth.refresh().subscribe({ error: () => (failed = true) });
      controller
        .expectOne('/api/auth/refresh')
        .flush(null, { status: 401, statusText: 'Unauthorized' });
      expect(failed).toBe(true);
      expect(auth.isLoggedIn()).toBe(false);
    });

    it('without a refresh token it fails without a call', () => {
      let failed = false;
      auth.refresh().subscribe({ error: () => (failed = true) });
      expect(failed).toBe(true);
      controller.expectNone('/api/auth/refresh');
    });
  });
});
