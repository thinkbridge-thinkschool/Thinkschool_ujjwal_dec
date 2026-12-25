import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { authInterceptor } from '../auth/auth.interceptor';
import { AuthService } from '../auth/auth.service';
import { NETWORK_MESSAGE, SERVER_MESSAGE } from '../http/app-error';
import { Quote } from './quote';
import { QuoteCreateReactiveComponent } from './quote-create-reactive.component';
import { LOGIN_REQUIRED_MESSAGE, NOT_ALLOWED_MESSAGE } from './quote-create.component';
import { AUTHOR_MESSAGE, TEXT_MESSAGE } from './quote-validators';

describe('QuoteCreateReactiveComponent', () => {
  let fixture: ComponentFixture<QuoteCreateReactiveComponent>;
  let component: QuoteCreateReactiveComponent;
  let http: HttpTestingController;
  let root: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteCreateReactiveComponent],
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QuoteCreateReactiveComponent);
    component = fixture.componentInstance;
    root = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  /** Lets the async submit handler finish (HTTP promise, then the finally block), then renders. */
  async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  function authorInput(): HTMLInputElement {
    const el = root.querySelector<HTMLInputElement>('#rf-quote-author');
    if (!el) throw new Error('author input missing');
    return el;
  }

  function textInput(): HTMLTextAreaElement {
    const el = root.querySelector<HTMLTextAreaElement>('#rf-quote-text');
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

  describe('validators (server rules, after trimming)', () => {
    it.each([
      ['empty', '', false],
      ['whitespace only', '   \t\n', false],
      ['1 character', 'a', true],
      ['200 characters', 'a'.repeat(200), true],
      ['200 characters plus padding', `  ${'a'.repeat(200)}  `, true],
      ['201 characters', 'a'.repeat(201), false],
    ])('author: %s -> valid %s', (_label: string, value: string, valid: boolean) => {
      const author = component.quoteForm.controls.author;
      author.setValue(value);
      expect(author.valid).toBe(valid);
      expect(author.errors).toEqual(valid ? null : { author: AUTHOR_MESSAGE });
    });

    it.each([
      ['empty', '', false],
      ['whitespace only', '     ', false],
      ['1 character', 'a', true],
      ['1000 characters', 'a'.repeat(1000), true],
      ['1000 characters plus padding', ` ${'a'.repeat(1000)} `, true],
      ['1001 characters', 'a'.repeat(1001), false],
    ])('text: %s -> valid %s', (_label: string, value: string, valid: boolean) => {
      const text = component.quoteForm.controls.text;
      text.setValue(value);
      expect(text.valid).toBe(valid);
      expect(text.errors).toEqual(valid ? null : { text: TEXT_MESSAGE });
    });
  });

  describe('labels and initial state', () => {
    it('every input has a <label for> that matches its id, distinct from the Signal Forms ids', () => {
      for (const id of ['rf-quote-author', 'rf-quote-text']) {
        expect(root.querySelector(`label[for="${id}"]`)).not.toBeNull();
        expect(root.querySelector(`#${id}`)).not.toBeNull();
      }
      expect(root.querySelector('#quote-author, #quote-text')).toBeNull();
      expect(root.querySelector('h2')?.textContent?.trim()).toBe('Add a quote (Reactive Forms)');
    });

    it('is pristine with no errors shown and a 0/1000 counter', () => {
      expect(root.querySelectorAll('[role="alert"]').length).toBe(0);
      expect(authorInput().hasAttribute('aria-invalid')).toBe(false);
      expect(root.querySelector('#rf-quote-text-count')?.textContent?.trim()).toBe('0/1000');
      expect(stateLine()).toBe(
        'pristine: true · dirty: false · touched: false · valid: false · submitting: false',
      );
    });

    it('counts trimmed text characters', async () => {
      await type(textInput(), '  hello world  ');
      expect(root.querySelector('#rf-quote-text-count')?.textContent?.trim()).toBe('11/1000');
    });

    it('the state line follows dirty, touched and valid', async () => {
      await type(authorInput(), 'Ada');
      expect(stateLine()).toContain('pristine: false · dirty: true · touched: false');
      await blur(authorInput());
      expect(stateLine()).toContain('touched: true · valid: false');
      await type(textInput(), 'Hello');
      expect(stateLine()).toContain('valid: true');
    });
  });

  describe('aria wiring', () => {
    it('after blur, an empty author gets aria-invalid and aria-describedby pointing at its visible error', async () => {
      await blur(authorInput());

      const input = authorInput();
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const describedBy = input.getAttribute('aria-describedby');
      expect(describedBy).toBe('rf-quote-author-error');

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
      expect(ids).toContain('rf-quote-text-error');
      expect(ids).toContain('rf-quote-text-count');
      expect(root.querySelector('#rf-quote-text-error')?.textContent?.trim()).toBe(TEXT_MESSAGE);
    });

    it('clears aria-invalid and aria-describedby once the value becomes valid', async () => {
      await blur(authorInput());
      await type(authorInput(), 'Ada');
      expect(authorInput().hasAttribute('aria-invalid')).toBe(false);
      expect(authorInput().hasAttribute('aria-describedby')).toBe(false);
      expect(root.querySelector('#rf-quote-author-error')).toBeNull();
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
      expect(root.querySelector('#rf-quote-text-count')?.textContent?.trim()).toBe('1001/1000');
      http.expectNone('/api/quotes');
    });

    it('a 201-character author is rejected before sending', async () => {
      await type(authorInput(), 'a'.repeat(201));
      await type(textInput(), 'Hello');
      await clickSubmit();

      expect(document.activeElement).toBe(authorInput());
      expect(root.querySelector('#rf-quote-author-error')?.textContent?.trim()).toBe(AUTHOR_MESSAGE);
      http.expectNone('/api/quotes');
    });
  });

  describe('server responses', () => {
    it('sends exactly { author, text } trimmed, disables the button while submitting, then resets and emits', async () => {
      const emitted: Quote[] = [];
      component.created.subscribe((q) => emitted.push(q));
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
      expect(stateLine()).toContain('submitting: true');

      // A second submit while the first is in flight sends nothing.
      await component.onSubmit();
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
      expect(stateLine()).toBe(
        'pristine: true · dirty: false · touched: false · valid: false · submitting: false',
      );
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
      expect(input.getAttribute('aria-describedby')).toContain('rf-quote-text-error');
      expect(root.querySelector('#rf-quote-text-error')?.textContent?.trim()).toBe(
        'text must be 1-1000 characters.',
      );
      expect(authorInput().hasAttribute('aria-invalid')).toBe(false);
      expect(document.activeElement).toBe(input);
      expect(root.querySelector('.form-error')).toBeNull();

      // The server error goes away once the user edits the field.
      await type(input, 'An edited quote.');
      expect(input.hasAttribute('aria-invalid')).toBe(false);
    });

    it('maps a 400 errors.author onto the author field and focuses it', async () => {
      await fillValid();
      await clickSubmit();

      http.expectOne('/api/quotes').flush(
        { title: 'One or more validation errors occurred.', errors: { author: ['author must be 1-200 characters.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();

      expect(root.querySelector('#rf-quote-author-error')?.textContent?.trim()).toBe(
        'author must be 1-200 characters.',
      );
      expect(document.activeElement).toBe(authorInput());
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
