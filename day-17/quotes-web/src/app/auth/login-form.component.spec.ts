import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TOO_MANY_ATTEMPTS_MESSAGE } from '../http/app-error';
import { AuthService } from './auth.service';
import { LoginFormComponent, WRONG_CREDENTIALS_MESSAGE } from './login-form.component';
import { EMAIL_MESSAGE, PASSWORD_MESSAGE } from './login-validators';

describe('LoginFormComponent', () => {
  let fixture: ComponentFixture<LoginFormComponent>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [LoginFormComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LoginFormComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  /** Lets the async submit handler finish (HTTP promise, then the form's submit promise), then renders. */
  async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  function input(id: string): HTMLInputElement {
    const el = root.querySelector<HTMLInputElement>(`#${id}`);
    if (!el) throw new Error(`${id} missing`);
    return el;
  }

  /** Pass null for email to leave the email field as it is. */
  async function fillAndSubmit(email: string | null, password: string): Promise<void> {
    if (email !== null) {
      input('login-email').value = email;
      input('login-email').dispatchEvent(new Event('input'));
    }
    input('login-password').value = password;
    input('login-password').dispatchEvent(new Event('input'));
    root.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    await fixture.whenStable();
  }

  it('posts the credentials and keeps the token in memory only', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await fillAndSubmit('ada@example.com', 'pw');

    const req = http.expectOne('/api/auth/login');
    expect(req.request.body).toEqual({ email: 'ada@example.com', password: 'pw' });
    req.flush({ access_token: 'abc', refresh_token: 'r', expires_in: 3600 });
    await settle();

    const auth = TestBed.inject(AuthService);
    expect(auth.accessToken()).toBe('abc');
    expect(setItem).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Signed in as ada@example.com');
    setItem.mockRestore();
  });

  it('shows a message for 401 and stays logged out', async () => {
    await fillAndSubmit('ada@example.com', 'wrong');
    http.expectOne('/api/auth/login').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();

    expect(root.querySelector('.form-error')?.textContent?.trim()).toBe(WRONG_CREDENTIALS_MESSAGE);
    expect(TestBed.inject(AuthService).isLoggedIn()).toBe(false);
  });

  it('shows "too many attempts" for 429 and stays logged out', async () => {
    await fillAndSubmit('ada@example.com', 'pw');
    http.expectOne('/api/auth/login').flush(
      {
        title: 'Too many requests',
        status: 429,
        detail: 'Too many attempts. Please wait and try again.',
      },
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '60' },
      },
    );
    await settle();

    expect(root.querySelector('.form-error')?.textContent?.trim()).toBe(TOO_MANY_ATTEMPTS_MESSAGE);
    expect(TestBed.inject(AuthService).isLoggedIn()).toBe(false);
  });

  it('focuses the first empty field on submit', async () => {
    await fillAndSubmit('', '');
    expect(document.activeElement).toBe(input('login-email'));
    http.expectNone('/api/auth/login');
  });

  it('a whitespace-only password with a valid email sends nothing and focuses the password field', async () => {
    await fillAndSubmit('ada@example.com', '    ');

    http.expectNone('/api/auth/login');
    const password = input('login-password');
    expect(document.activeElement).toBe(password);
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(password.getAttribute('aria-describedby')).toBe('login-password-error');
    const error = root.querySelector('#login-password-error');
    expect(error?.getAttribute('role')).toBe('alert');
    expect(error?.textContent?.trim()).toBe(PASSWORD_MESSAGE);
    expect(input('login-email').hasAttribute('aria-invalid')).toBe(false);
  });

  it('a whitespace-only email sends nothing and focuses the email field', async () => {
    // type="email" inputs strip surrounding whitespace in the browser (and in jsdom),
    // so the whitespace is fed through the model the way a non-email input would deliver it.
    fixture.componentInstance.loginForm.email().value.set('   ');
    await fillAndSubmit(null, 'pw');

    http.expectNone('/api/auth/login');
    const email = input('login-email');
    expect(document.activeElement).toBe(email);
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-describedby')).toBe('login-email-error');
    expect(root.querySelector('#login-email-error')?.textContent?.trim()).toBe(EMAIL_MESSAGE);
  });

  it('sends the password exactly as typed, without trimming', async () => {
    await fillAndSubmit('ada@example.com', '  pass word  ');
    const req = http.expectOne('/api/auth/login');
    expect(req.request.body).toEqual({ email: 'ada@example.com', password: '  pass word  ' });
    req.flush({ access_token: 'abc', refresh_token: 'r', expires_in: 3600 });
    await settle();
  });
});
