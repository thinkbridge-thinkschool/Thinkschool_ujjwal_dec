import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { NETWORK_MESSAGE, SERVER_MESSAGE, VALIDATION_MESSAGE } from '../http/app-error';
import { QuoteListComponent } from './quote-list.component';

describe('QuoteListComponent error messages', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [QuoteListComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Creates the component, fails its initial load with the given response, returns the message. */
  function failWith(
    body: string | object,
    status: number,
    statusText: string,
    headers: Record<string, string> = { 'Content-Type': 'text/plain' },
  ): string {
    const fixture = TestBed.createComponent(QuoteListComponent);
    http.expectOne((r) => r.url === '/api/quotes').flush(body, { status, statusText, headers });
    const component = fixture.componentInstance;
    expect(component.status()).toBe('error');
    return component.errorMessage();
  }

  it('status 0 (no connection) shows the network message', () => {
    const fixture = TestBed.createComponent(QuoteListComponent);
    http
      .expectOne((r) => r.url === '/api/quotes')
      .error(new ProgressEvent('error'), { status: 0, statusText: '' });
    expect(fixture.componentInstance.errorMessage()).toBe(NETWORK_MESSAGE);
  });

  it('dev proxy 500 with no body (API down) shows the network message', () => {
    expect(failWith('', 500, 'Internal Server Error')).toBe(NETWORK_MESSAGE);
  });

  it('a 504 that is not ProblemDetails shows the network message', () => {
    expect(failWith({ title: 'Gateway Timeout' }, 504, 'Gateway Timeout', {})).toBe(NETWORK_MESSAGE);
  });

  it('real API 500 ProblemDetails shows the friendly server message', () => {
    const body = { title: 'An error occurred while processing your request.', status: 500 };
    const headers = { 'Content-Type': 'application/problem+json' };
    expect(failWith(body, 500, 'Internal Server Error', headers)).toBe(SERVER_MESSAGE);
  });

  it('400 shows the first validation message from the server', () => {
    const body = {
      title: 'One or more validation errors occurred.',
      status: 400,
      errors: { size: ['size must be between 1 and 100.'] },
    };
    expect(failWith(body, 400, 'Bad Request')).toBe('size must be between 1 and 100.');
  });

  it('400 without errors falls back to the generic validation message', () => {
    const body = { title: 'One or more validation errors occurred.', status: 400 };
    expect(failWith(body, 400, 'Bad Request')).toBe(VALIDATION_MESSAGE);
  });

  it('clicking a quote selects and highlights it and asks the detail view for it', async () => {
    const fixture = TestBed.createComponent(QuoteListComponent);
    http.expectOne((r) => r.url === '/api/quotes').flush([
      { id: 1, author: 'A', text: 'First', createdAt: '2026-12-10T11:01:40', isDeleted: false, ownerId: 'o1' },
      { id: 2, author: 'B', text: 'Second', createdAt: '2026-12-10T11:01:40', isDeleted: false, ownerId: 'o2' },
    ]);
    await fixture.whenStable();

    const root = fixture.nativeElement as HTMLElement;
    const items = root.querySelectorAll<HTMLButtonElement>('button.item');
    expect(items.length).toBe(2);

    items[1].click();
    await fixture.whenStable();

    expect(fixture.componentInstance.selectedId()).toBe(2);
    expect(items[1].classList.contains('selected')).toBe(true);
    expect(items[0].classList.contains('selected')).toBe(false);
    http.expectOne('/api/quotes/2').flush({
      id: 2, author: 'B', text: 'Second', createdAt: '2026-12-10T11:01:40', isDeleted: false, ownerId: 'o2',
    });
  });
});
