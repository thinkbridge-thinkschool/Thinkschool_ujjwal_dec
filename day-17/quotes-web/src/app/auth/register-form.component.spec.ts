import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { TOO_MANY_ATTEMPTS_MESSAGE } from '../http/app-error';
import { errorInterceptor } from '../http/error.interceptor';
import { AuthService } from './auth.service';
import {
  EMAIL_TAKEN_MESSAGE,
  LOGIN_AFTER_REGISTER_FAILED_MESSAGE,
  REGISTER_FAILED_MESSAGE,
  RegisterFormComponent,
} from './register-form.component';
import {
  EMAIL_FORMAT_MESSAGE,
  EMAIL_REQUIRED_MESSAGE,
  PASSWORD_LENGTH_MESSAGE,
  PASSWORDS_DIFFER_MESSAGE,
  PASSWORD_TOO_LONG_MESSAGE,
} from './register-validators';

const PROBLEM_JSON = { 'Content-Type': 'application/problem+json' };

describe('RegisterFormComponent', () => {
  let fixture: ComponentFixture<RegisterFormComponent>;
  let http: HttpTestingController;
  let root: HTMLElement;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [RegisterFormComponent],
      providers: [
        // The real error interceptor, so the form sees AppError exactly as in the app.
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(RegisterFormComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  function input(id: string): HTMLInputElement {
    const el = root.querySelector<HTMLInputElement>(`#${id}`);
    if (!el) throw new Error(`${id} missing`);
    return el;
  }

  function submitButton(): HTMLButtonElement {
    const el = root.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!el) throw new Error('submit missing');
    return el;
  }

  async function fillAndSubmit(email: string, password: string, confirm = password): Promise<void> {
    for (const [id, value] of [
      ['register-email', email],
      ['register-password', password],
      ['register-confirm', confirm],
    ] as const) {
      input(id).value = value;
      input(id).dispatchEvent(new Event('input'));
    }
    submitButton().click();
    await fixture.whenStable();
  }

  function formErrors(): string[] {
    return [...root.querySelectorAll('.form-errors .form-error')].map(
      (p) => p.textContent?.trim() ?? '',
    );
  }

  describe('client-side validation (sends nothing)', () => {
    it('empty form: focuses email and shows it is required', async () => {
      await fillAndSubmit('', '');
      http.expectNone('/api/auth/register');
      expect(document.activeElement).toBe(input('register-email'));
      expect(root.querySelector('#register-email-error')?.textContent?.trim()).toBe(
        EMAIL_REQUIRED_MESSAGE,
      );
    });

    it('bad email format', async () => {
      await fillAndSubmit('not-an-email', 'secret-123');
      http.expectNone('/api/auth/register');
      const email = input('register-email');
      expect(document.activeElement).toBe(email);
      expect(email.getAttribute('aria-invalid')).toBe('true');
      expect(root.querySelector('#register-email-error')?.textContent?.trim()).toBe(
        EMAIL_FORMAT_MESSAGE,
      );
    });

    it('password shorter than 8 characters', async () => {
      await fillAndSubmit('ada@example.com', 'short');
      http.expectNone('/api/auth/register');
      expect(document.activeElement).toBe(input('register-password'));
      expect(root.querySelector('#register-password-error')?.textContent?.trim()).toBe(
        PASSWORD_LENGTH_MESSAGE,
      );
    });

    it('password over 72 UTF-8 bytes (37 × é is only 37 characters)', async () => {
      const tooLong = 'é'.repeat(37);
      await fillAndSubmit('ada@example.com', tooLong);
      http.expectNone('/api/auth/register');
      expect(document.activeElement).toBe(input('register-password'));
      expect(root.querySelector('#register-password-error')?.textContent?.trim()).toBe(
        PASSWORD_TOO_LONG_MESSAGE,
      );
    });

    it('passwords that do not match', async () => {
      await fillAndSubmit('ada@example.com', 'secret-123', 'secret-124');
      http.expectNone('/api/auth/register');
      const confirm = input('register-confirm');
      expect(document.activeElement).toBe(confirm);
      expect(confirm.getAttribute('aria-describedby')).toBe('register-confirm-error');
      expect(root.querySelector('#register-confirm-error')?.textContent?.trim()).toBe(
        PASSWORDS_DIFFER_MESSAGE,
      );
    });

    it('fixing the password clears the mismatch error', async () => {
      await fillAndSubmit('ada@example.com', 'secret-123', 'secret-124');
      input('register-password').value = 'secret-124';
      input('register-password').dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(root.querySelector('#register-confirm-error')).toBeNull();
      http.expectNone('/api/auth/register');
    });
  });

  it('registers, logs in with the same credentials, then goes home', async () => {
    await fillAndSubmit(' ada@example.com ', 'secret-123');

    const register = http.expectOne('/api/auth/register');
    expect(register.request.method).toBe('POST');
    expect(register.request.body).toEqual({ email: 'ada@example.com', password: 'secret-123' });
    register.flush({ id: 7, email: 'ada@example.com' }, { status: 201, statusText: 'Created' });
    await settle();

    const login = http.expectOne('/api/auth/login');
    expect(login.request.body).toEqual({ email: 'ada@example.com', password: 'secret-123' });
    login.flush({ access_token: 'abc', refresh_token: 'r', expires_in: 900 });
    await settle();

    expect(TestBed.inject(AuthService).isLoggedIn()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('disables the submit button while sending', async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    await fixture.whenStable();

    expect(submitButton().disabled).toBe(true);
    expect(submitButton().getAttribute('aria-busy')).toBe('true');
    expect(submitButton().textContent?.trim()).toBe('Creating account…');

    http
      .expectOne('/api/auth/register')
      .flush(
        { status: 409, detail: 'This email is already registered.' },
        { status: 409, statusText: 'Conflict', headers: PROBLEM_JSON },
      );
    await settle();
    expect(submitButton().disabled).toBe(false);
  });

  it('409 says the email is already registered, and does not log in', async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    http.expectOne('/api/auth/register').flush(
      {
        title: 'Email already registered',
        status: 409,
        detail: 'This email is already registered.',
      },
      { status: 409, statusText: 'Conflict', headers: PROBLEM_JSON },
    );
    await settle();

    expect(formErrors()).toEqual([EMAIL_TAKEN_MESSAGE]);
    expect(root.querySelector('.form-errors')?.getAttribute('role')).toBe('alert');
    http.expectNone('/api/auth/login');
    expect(TestBed.inject(AuthService).isLoggedIn()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("400 shows every one of the server's validation messages", async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    http.expectOne('/api/auth/register').flush(
      {
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: {
          email: ['email must be a valid email address.'],
          password: ['password must be at least 8 characters.'],
        },
      },
      { status: 400, statusText: 'Bad Request', headers: PROBLEM_JSON },
    );
    await settle();

    expect(formErrors()).toEqual([
      'email must be a valid email address.',
      'password must be at least 8 characters.',
    ]);
    http.expectNone('/api/auth/login');
  });

  it('429 says to wait, and does not log in', async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    http.expectOne('/api/auth/register').flush(
      {
        title: 'Too many requests',
        status: 429,
        detail: 'Too many attempts. Please wait and try again.',
      },
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { ...PROBLEM_JSON, 'Retry-After': '42' },
      },
    );
    await settle();

    expect(formErrors()).toEqual([TOO_MANY_ATTEMPTS_MESSAGE]);
    http.expectNone('/api/auth/login');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('account created but the automatic login hits 429: says both', async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    http
      .expectOne('/api/auth/register')
      .flush({ id: 7, email: 'ada@example.com' }, { status: 201, statusText: 'Created' });
    await settle();
    http
      .expectOne('/api/auth/login')
      .flush(
        { status: 429, detail: 'Too many attempts. Please wait and try again.' },
        { status: 429, statusText: 'Too Many Requests', headers: PROBLEM_JSON },
      );
    await settle();

    expect(formErrors()).toEqual([LOGIN_AFTER_REGISTER_FAILED_MESSAGE, TOO_MANY_ATTEMPTS_MESSAGE]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('any other error shows a generic message', async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    http
      .expectOne('/api/auth/register')
      .flush(
        { title: 'Server error', status: 500 },
        { status: 500, statusText: 'Server Error', headers: PROBLEM_JSON },
      );
    await settle();

    expect(formErrors()).toEqual([REGISTER_FAILED_MESSAGE]);
  });

  it('account created but the automatic login fails: says so and stays put', async () => {
    await fillAndSubmit('ada@example.com', 'secret-123');
    http
      .expectOne('/api/auth/register')
      .flush({ id: 7, email: 'ada@example.com' }, { status: 201, statusText: 'Created' });
    await settle();
    http.expectOne('/api/auth/login').flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();

    expect(formErrors()).toEqual([LOGIN_AFTER_REGISTER_FAILED_MESSAGE]);
    expect(navigate).not.toHaveBeenCalled();
  });
});
