import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { authInterceptor } from '../auth/auth.interceptor';
import { AuthService } from '../auth/auth.service';
import { NOT_FOUND_MESSAGE } from '../quotes/quote-detail.component';
import { fakeJwt } from '../testing/test-jwt';
import { quote } from '../testing/test-quotes';
import {
  DELETED_MESSAGE,
  DELETE_FORBIDDEN_MESSAGE,
  DELETE_LOGIN_MESSAGE,
  HomePageComponent,
} from './home-page.component';

const MINE = quote(1, { ownerId: '42', author: 'Me' });
const THEIRS = quote(2, { ownerId: '7', author: 'Someone else' });

describe('HomePageComponent owner-only delete', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  let auth: AuthService;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: '', component: HomePageComponent }], withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  function root(): HTMLElement {
    const el = harness.routeNativeElement;
    if (!el) throw new Error('no routed component');
    return el;
  }

  async function stable(): Promise<void> {
    await harness.fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  function logInAs(sub: string): void {
    auth.login('me@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({ access_token: fakeJwt({ sub, email: 'me@example.com' }), refresh_token: 'r', expires_in: 3600 });
  }

  async function loadHome(): Promise<void> {
    await harness.navigateByUrl('/?page=2&size=10');
    http.expectOne((r) => r.url === '/api/quotes').flush([MINE, THEIRS]);
    await stable();
  }

  function card(index: number): HTMLElement {
    const el = root().querySelectorAll<HTMLElement>('app-quote-card')[index];
    if (!el) throw new Error(`card ${index} missing`);
    return el;
  }

  function dialog(): HTMLElement | null {
    return root().querySelector<HTMLElement>('[role="alertdialog"]');
  }

  function dialogButton(cls: 'cancel' | 'confirm'): HTMLButtonElement {
    const el = dialog()?.querySelector<HTMLButtonElement>(`button.${cls}`);
    if (!el) throw new Error(`${cls} button missing`);
    return el;
  }

  async function startDeletingMine(): Promise<HTMLButtonElement> {
    logInAs('42');
    await loadHome();
    const deleteButton = card(0).querySelector<HTMLButtonElement>('button.delete');
    if (!deleteButton) throw new Error('delete button missing');
    deleteButton.click();
    await stable();
    return deleteButton;
  }

  it('shows no Delete button when logged out', async () => {
    await loadHome();
    expect(root().querySelectorAll('button.delete').length).toBe(0);
  });

  it('shows Delete only on the card whose ownerId equals the JWT sub', async () => {
    logInAs('42');
    await loadHome();
    expect(card(0).querySelector('button.delete')?.getAttribute('aria-label')).toBe('Delete quote by Me');
    expect(card(1).querySelector('button.delete')).toBeNull();
  });

  it('shows Delete in the preview for the owner only', async () => {
    logInAs('42');
    await loadHome();

    card(1).querySelector<HTMLButtonElement>('button.open')?.click();
    await stable();
    expect(root().querySelector('[role="dialog"] button.delete')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await stable();

    card(0).querySelector<HTMLButtonElement>('button.open')?.click();
    await stable();
    root().querySelector<HTMLButtonElement>('[role="dialog"] button.delete')?.click();
    await stable();
    expect(root().querySelector('[role="dialog"]')).toBeNull();
    expect(dialog()).not.toBeNull();
    dialogButton('cancel').click();
    await stable();
  });

  it('asks first: nothing is sent until Delete is confirmed, then it reloads the same page', async () => {
    await startDeletingMine();

    expect(dialog()?.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(dialogButton('cancel'));
    http.expectNone((r) => r.method === 'DELETE');

    dialogButton('confirm').click();
    await stable();
    const req = http.expectOne((r) => r.method === 'DELETE' && r.url === '/api/quotes/1');
    expect(req.request.headers.get('Authorization')).toMatch(/^Bearer /);
    expect(dialogButton('confirm').textContent?.trim()).toBe('Deleting…');

    req.flush(null, { status: 204, statusText: 'No Content' });
    await stable();

    http
      .expectOne((r) => r.url === '/api/quotes' && r.params.get('page') === '2' && r.params.get('size') === '10')
      .flush([THEIRS]);
    await stable();
    expect(dialog()).toBeNull();
    expect(root().querySelector('[role="status"].action-status')?.textContent?.trim()).toBe(DELETED_MESSAGE);
    expect(document.activeElement?.id).toBe('home-heading');
  });

  it('Cancel sends nothing and returns focus to the Delete button', async () => {
    const deleteButton = await startDeletingMine();
    dialogButton('cancel').click();
    await stable();

    expect(dialog()).toBeNull();
    http.expectNone((r) => r.method === 'DELETE');
    expect(document.activeElement).toBe(deleteButton);
  });

  it('shows the 403 message and keeps the user logged in', async () => {
    await startDeletingMine();
    dialogButton('confirm').click();
    await stable();
    http
      .expectOne((r) => r.method === 'DELETE')
      .flush({ title: 'Forbidden', status: 403 }, { status: 403, statusText: 'Forbidden' });
    await stable();

    const alert = root().querySelector('.action-error');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.textContent?.trim()).toBe(DELETE_FORBIDDEN_MESSAGE);
    expect(auth.isLoggedIn()).toBe(true);
  });

  it('a 401 logs out, asks to log in and hides Delete', async () => {
    await startDeletingMine();
    dialogButton('confirm').click();
    await stable();
    http.expectOne((r) => r.method === 'DELETE').flush(null, { status: 401, statusText: 'Unauthorized' });
    await stable();
    // The 401 logs out: the refresh token is revoked on the server, then the session is cleared.
    http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await stable();

    expect(root().querySelector('.action-error')?.textContent?.trim()).toBe(DELETE_LOGIN_MESSAGE);
    expect(auth.isLoggedIn()).toBe(false);
    expect(root().querySelectorAll('button.delete').length).toBe(0);
  });

  it('a 404 says the quote no longer exists and reloads the page', async () => {
    await startDeletingMine();
    dialogButton('confirm').click();
    await stable();
    http.expectOne((r) => r.method === 'DELETE').flush(null, { status: 404, statusText: 'Not Found' });
    await stable();

    expect(root().querySelector('.action-error')?.textContent?.trim()).toBe(NOT_FOUND_MESSAGE);
    http.expectOne((r) => r.url === '/api/quotes').flush([THEIRS]);
    await stable();
  });
});
