import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { authInterceptor } from '../auth/auth.interceptor';
import { AuthService } from '../auth/auth.service';
import { NETWORK_MESSAGE, SERVER_MESSAGE } from '../http/app-error';
import { Quote } from './quote';
import {
  LOGIN_REQUIRED_MESSAGE,
  NOT_ALLOWED_MESSAGE,
  QuoteCreateComponent,
} from './quote-create.component';
import { AUTHOR_MESSAGE, TEXT_MESSAGE } from './quote-validators';

describe('QuoteCreateComponent', () => {
  let fixture: ComponentFixture<QuoteCreateComponent>;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteCreateComponent],
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QuoteCreateComponent);
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  /** Lets the async submit handler finish (HTTP promise, then the form's submit promise), then renders. */
  async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  function authorInput(): HTMLInputElement {
    const el = root.querySelector<HTMLInputElement>('#quote-author');
    if (!el) throw new Error('author input missing');
    return el;
  }

  function textInput(): HTMLTextAreaElement {
    const el = root.querySelector<HTMLTextAreaElement>('#quote-text');
    if (!el) throw new Error('text input missing');
    return el;
  }

  function submitButton(): HTMLButtonElement {
    const el = root.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!el) throw new Error('submit button missing');
    return el;
  }

  function stateLine(): string {
    return (root.querySelector('[data-testid="form-state"]')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
    el.value = value;
    el.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function blur(el: HTMLElement): Promise<void> {
    el.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
  }

  async function clickSubmit(): Promise<void> {
    submitButton().click();
    await fixture.whenStable();
  }

  async function fillValid(): Promise<void> {
    await type(authorInput(), '  Ada Lovelace ');
    await type(textInput(), ' The engine weaves algebraic patterns. ');
  }

  function statusText(): string {
    return (root.querySelector('[role="status"]')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  /** Answers the GET /api/quotes/count call made after a successful create. */
  async function flushCount(count: number): Promise<void> {
    const req = http.expectOne('/api/quotes/count');
    expect(req.request.method).toBe('GET');
    req.flush({ count });
    await settle();
  }

  function created(id: number): Quote {
    return {
      id,
      author: 'Ada Lovelace',
      text: 'The engine weaves algebraic patterns.',
      createdAt: '2026-12-22T09:00:00.5',
      isDeleted: false,
      ownerId: 'user-1',
    };
  }

  describe('labels and initial state', () => {
    it('every input has a <label for> that matches its id', () => {
      for (const id of ['quote-author', 'quote-text']) {
        expect(root.querySelector(`label[for="${id}"]`)).not.toBeNull();
        expect(root.querySelector(`#${id}`)).not.toBeNull();
      }
    });

    it('is pristine with no errors shown and a 0/1000 counter', () => {
      expect(root.querySelectorAll('[role="alert"]').length).toBe(0);
      expect(authorInput().hasAttribute('aria-invalid')).toBe(false);
      expect(root.querySelector('#quote-text-count')?.textContent?.trim()).toBe('0/1000');
    });

    it('counts trimmed text characters', async () => {
      await type(textInput(), '  hello world  ');
      expect(root.querySelector('#quote-text-count')?.textContent?.trim()).toBe('11/1000');
    });

    it('the state line follows dirty, touched, valid and submitting', async () => {
      expect(stateLine()).toBe(
        'pristine: true · dirty: false · touched: false · valid: false · submitting: false',
      );
      await type(authorInput(), 'Ada');
      expect(stateLine()).toContain('pristine: false · dirty: true · touched: false');
      await blur(authorInput());
      expect(stateLine()).toContain('touched: true · valid: false');
      await type(textInput(), 'Hello');
      expect(stateLine()).toContain('valid: true · submitting: false');

      await clickSubmit();
      const req = http.expectOne('/api/quotes');
      expect(stateLine()).toContain('submitting: true');
      req.flush(created(7), { status: 201, statusText: 'Created' });
      await settle();
      await flushCount(1);
      expect(stateLine()).toBe(
        'pristine: true · dirty: false · touched: false · valid: false · submitting: false',
      );
    });
  });

  describe('aria wiring', () => {
    it('after blur, an empty author gets aria-invalid and aria-describedby pointing at its visible error', async () => {
      await blur(authorInput());

      const input = authorInput();
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const describedBy = input.getAttribute('aria-describedby');
      expect(describedBy).toBe('quote-author-error');

      const error = root.querySelector(`#${describedBy}`);
      expect(error?.textContent?.trim()).toBe(AUTHOR_MESSAGE);
      expect(error?.getAttribute('role')).toBe('alert');
    });

    it('whitespace-only text is invalid and described by its error and the counter', async () => {
      await type(textInput(), '     ');
      await blur(textInput());

      const input = textInput();
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
      expect(ids).toContain('quote-text-error');
      expect(ids).toContain('quote-text-count');
      expect(root.querySelector('#quote-text-error')?.textContent?.trim()).toBe(TEXT_MESSAGE);
    });

    it('clears aria-invalid and aria-describedby once the value becomes valid', async () => {
      await blur(authorInput());
      await type(authorInput(), 'Ada');
      expect(authorInput().hasAttribute('aria-invalid')).toBe(false);
      expect(authorInput().hasAttribute('aria-describedby')).toBe(false);
      expect(root.querySelector('#quote-author-error')).toBeNull();
    });
  });

  describe('submit with invalid fields', () => {
    it('moves focus to the first invalid field (author) and sends nothing', async () => {
      textInput().focus();
      await clickSubmit();

      expect(document.activeElement).toBe(authorInput());
      expect(root.querySelectorAll('.field-error').length).toBe(2);
      http.expectNone('/api/quotes');
    });

    it('moves focus to text when only text is invalid', async () => {
      await type(authorInput(), 'Ada');
      await type(textInput(), 'a'.repeat(1001));
      await clickSubmit();

      expect(document.activeElement).toBe(textInput());
      expect(root.querySelector('#quote-text-count')?.textContent?.trim()).toBe('1001/1000');
      http.expectNone('/api/quotes');
    });
  });

  describe('server responses', () => {
    it('sends exactly { author, text } trimmed, disables the button while submitting, then resets and emits', async () => {
      const emitted: Quote[] = [];
      fixture.componentInstance.created.subscribe((q) => emitted.push(q));
      await fillValid();
      await clickSubmit();

      const req = http.expectOne('/api/quotes');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        author: 'Ada Lovelace',
        text: 'The engine weaves algebraic patterns.',
      });
      expect(submitButton().disabled).toBe(true);
      expect(submitButton().getAttribute('aria-busy')).toBe('true');

      // A second submit while the first is in flight sends nothing.
      await fixture.componentInstance.onSubmit(new Event('submit'));
      http.expectNone('/api/quotes');

      req.flush(created(41), { status: 201, statusText: 'Created' });
      await settle();

      expect(emitted.map((q) => q.id)).toEqual([41]);
      expect(emitted[0].createdAt).toBe('2026-12-22T09:00:00.5Z');
      expect(submitButton().disabled).toBe(false);
      expect(authorInput().value).toBe('');
      expect(textInput().value).toBe('');
      expect(root.querySelectorAll('[role="alert"]').length).toBe(0);
      expect(statusText()).toBe('Quote added by Ada Lovelace.');
      await flushCount(3);
      expect(statusText()).toBe('Quote #3 added by Ada Lovelace.');
    });

    it('after a 201 shows the live-quote count from GET /api/quotes/count, not the id', async () => {
      await fillValid();
      await clickSubmit();
      http.expectOne('/api/quotes').flush(created(41), { status: 201, statusText: 'Created' });
      await settle();

      expect(statusText()).toBe('Quote added by Ada Lovelace.'); // while the count loads
      await flushCount(7);
      expect(statusText()).toBe('Quote #7 added by Ada Lovelace.');
      expect(root.querySelectorAll('[role="alert"]').length).toBe(0);
    });

    it('if the count call fails, keeps the plain message and shows no error', async () => {
      await fillValid();
      await clickSubmit();
      http.expectOne('/api/quotes').flush(created(41), { status: 201, statusText: 'Created' });
      await settle();

      http.expectOne('/api/quotes/count').flush('', { status: 500, statusText: 'Internal Server Error' });
      await settle();

      expect(statusText()).toBe('Quote added by Ada Lovelace.');
      expect(root.querySelectorAll('[role="alert"]').length).toBe(0);
      expect(root.querySelector('.form-error')).toBeNull();
    });

    it('maps a 400 errors.text onto the text field and focuses it', async () => {
      await fillValid();
      await clickSubmit();

      http.expectOne('/api/quotes').flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { text: ['text must be 1-1000 characters.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();

      const input = textInput();
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toContain('quote-text-error');
      expect(root.querySelector('#quote-text-error')?.textContent?.trim()).toBe(
        'text must be 1-1000 characters.',
      );
      expect(authorInput().hasAttribute('aria-invalid')).toBe(false);
      expect(document.activeElement).toBe(input);
      expect(root.querySelector('.form-error')).toBeNull();
    });

    it('a 400 text error clears when Text is edited, and a second submit sends a new POST', async () => {
      await fillValid();
      await clickSubmit();

      http.expectOne('/api/quotes').flush(
        {
          title: 'One or more validation errors occurred.',
          status: 400,
          errors: { text: ['text must be 1-1000 characters.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();
      expect(textInput().getAttribute('aria-invalid')).toBe('true');

      await type(textInput(), 'An edited quote.');
      expect(textInput().hasAttribute('aria-invalid')).toBe(false);
      expect(root.querySelector('#quote-text-error')).toBeNull();

      await clickSubmit();
      const req = http.expectOne('/api/quotes');
      expect(req.request.body).toEqual({ author: 'Ada Lovelace', text: 'An edited quote.' });
      req.flush(created(42), { status: 201, statusText: 'Created' });
      await settle();
      await flushCount(12);
      expect(statusText()).toBe('Quote #12 added by Ada Lovelace.');
    });

    it('maps a 400 errors.author onto the author field', async () => {
      await fillValid();
      await clickSubmit();

      http.expectOne('/api/quotes').flush(
        { title: 'One or more validation errors occurred.', errors: { author: ['author must be 1-200 characters.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();

      expect(root.querySelector('#quote-author-error')?.textContent?.trim()).toBe(
        'author must be 1-200 characters.',
      );
      expect(textInput().hasAttribute('aria-invalid')).toBe(false);
    });

    it('shows "Please log in" for 401 and drops the token', async () => {
      const auth = TestBed.inject(AuthService);
      auth.login('a@example.com', 'pw').subscribe();
      http.expectOne('/api/auth/login').flush({ access_token: 'expired', refresh_token: 'r', expires_in: 1 });
      expect(auth.isLoggedIn()).toBe(true);

      await fillValid();
      await clickSubmit();
      http.expectOne('/api/quotes').flush(null, { status: 401, statusText: 'Unauthorized' });
      await settle();
      // The 401 logs out: the refresh token is revoked on the server, then the session is cleared.
      const logout = http.expectOne('/api/auth/logout');
      expect(logout.request.body).toEqual({ refresh_token: 'r' });
      logout.flush(null, { status: 204, statusText: 'No Content' });
      await settle();

      const alert = root.querySelector('.form-error');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent).toContain('Please log in');
      expect(alert?.textContent?.trim()).toBe(LOGIN_REQUIRED_MESSAGE);
      expect(auth.isLoggedIn()).toBe(false);
      expect(authorInput().value).toBe('  Ada Lovelace ');
    });

    it('shows "not allowed" for 403 and keeps the token', async () => {
      const auth = TestBed.inject(AuthService);
      auth.login('a@example.com', 'pw').subscribe();
      http.expectOne('/api/auth/login').flush({ access_token: 'no-scope', refresh_token: 'r', expires_in: 3600 });

      await fillValid();
      await clickSubmit();
      http.expectOne('/api/quotes').flush(
        { title: 'Forbidden', status: 403 },
        { status: 403, statusText: 'Forbidden' },
      );
      await settle();

      const alert = root.querySelector('.form-error');
      expect(alert?.getAttribute('role')).toBe('alert');
      expect(alert?.textContent?.trim()).toBe(NOT_ALLOWED_MESSAGE);
      expect(alert?.textContent).not.toContain('Please log in');
      expect(auth.isLoggedIn()).toBe(true);
      expect(auth.accessToken()).toBe('no-scope');
    });

    it('shows the network message when the dev proxy answers 500 (API down)', async () => {
      await fillValid();
      await clickSubmit();
      http.expectOne('/api/quotes').flush('', { status: 500, statusText: 'Internal Server Error' });
      await settle();

      expect(root.querySelector('.form-error')?.textContent?.trim()).toBe(NETWORK_MESSAGE);
    });

    it('shows the friendly server message on a real API 500 (ProblemDetails)', async () => {
      await fillValid();
      await clickSubmit();
      http.expectOne('/api/quotes').flush(
        { title: 'An error occurred while processing your request.', status: 500 },
        {
          status: 500,
          statusText: 'Internal Server Error',
          headers: { 'Content-Type': 'application/problem+json' },
        },
      );
      await settle();

      expect(root.querySelector('.form-error')?.textContent?.trim()).toBe(SERVER_MESSAGE);
    });
  });
});
