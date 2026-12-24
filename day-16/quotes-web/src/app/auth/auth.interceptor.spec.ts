import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => controller.verify());

  function logIn(token: string): void {
    auth.login('a@example.com', 'secret').subscribe();
    controller
      .expectOne('/api/auth/login')
      .flush({ access_token: token, refresh_token: 'r', expires_in: 3600 });
  }

  it('adds no Authorization header when there is no token', () => {
    http.get('/api/quotes').subscribe();
    const req = controller.expectOne('/api/quotes');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
  });

  it('adds Authorization: Bearer <token> to /api requests once logged in', () => {
    logIn('token-123');
    http.post('/api/quotes', { author: 'A', text: 'T' }).subscribe();
    const req = controller.expectOne('/api/quotes');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-123');
    req.flush({});
  });

  it('does not add the header to requests outside /api', () => {
    logIn('token-123');
    http.get('/assets/config.json').subscribe();
    http.get('https://example.com/api/quotes').subscribe();
    const local = controller.expectOne('/assets/config.json');
    const external = controller.expectOne('https://example.com/api/quotes');
    expect(local.request.headers.has('Authorization')).toBe(false);
    expect(external.request.headers.has('Authorization')).toBe(false);
    local.flush({});
    external.flush({});
  });

  it('stops adding the header after logout', async () => {
    logIn('token-123');
    const done = auth.logout();
    controller.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await done;
    http.get('/api/quotes').subscribe();
    const req = controller.expectOne('/api/quotes');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
  });
});
