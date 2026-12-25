import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';

import { AppError } from '../http/app-error';
import { Quote } from './quote';
import { NOT_FOUND_MESSAGE, QuoteDetailComponent } from './quote-detail.component';
import { QuoteService } from './quote.service';

function quote(id: number, author: string): Quote {
  return {
    id,
    author,
    text: `Text of quote ${id}`,
    createdAt: '2026-12-10T11:01:40.163872',
    isDeleted: false,
    ownerId: `owner-${id}`,
  };
}

function text(fixture: ComponentFixture<QuoteDetailComponent>): string {
  return (fixture.nativeElement as HTMLElement).textContent ?? '';
}

async function select(fixture: ComponentFixture<QuoteDetailComponent>, id: number | null): Promise<void> {
  fixture.componentRef.setInput('quoteId', id);
  await fixture.whenStable();
}

describe('QuoteDetailComponent with HttpClient', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<QuoteDetailComponent>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [QuoteDetailComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(QuoteDetailComponent);
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('asks the user to select a quote when nothing is selected', () => {
    expect(text(fixture)).toContain('Select a quote');
  });

  it('shows the selected quote', async () => {
    await select(fixture, 7);
    expect(text(fixture)).toContain('Loading quote 7');

    http.expectOne('/api/quotes/7').flush(quote(7, 'Ada Lovelace'));
    await fixture.whenStable();

    const component = fixture.componentInstance;
    expect(component.loading()).toBe(false);
    expect(component.error()).toBeNull();
    expect(component.quote()?.createdAt).toBe('2026-12-10T11:01:40.163872Z');

    const rendered = text(fixture);
    expect(rendered).toContain('Text of quote 7');
    expect(rendered).toContain('Ada Lovelace');
    expect(rendered).toContain('owner-7');
    expect(rendered).toContain('2026');
    expect((fixture.nativeElement as HTMLElement).querySelector('.id')?.textContent).toBe('7');
  });

  it('shows a clear message for 404 with an empty body', async () => {
    await select(fixture, 99);
    http.expectOne('/api/quotes/99').flush('', { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(fixture.componentInstance.error()).toBe(NOT_FOUND_MESSAGE);
    expect(fixture.componentInstance.quote()).toBeNull();
    expect(text(fixture)).toContain('This quote no longer exists');
  });

  it('shows the same message for 404 with a ProblemDetails body', async () => {
    await select(fixture, 99);
    http
      .expectOne('/api/quotes/99')
      .flush({ title: 'Not Found', status: 404 }, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(text(fixture)).toContain('This quote no longer exists');
  });
});

describe('QuoteDetailComponent stale responses', () => {
  /** Fake service: each getQuote(id) call returns a Subject the test answers whenever it likes. */
  class ControlledQuoteService {
    readonly pending = new Map<number, Subject<Quote>>();

    /** Nothing cached: every selection starts in the loading state. */
    cachedQuote(): Quote | undefined {
      return undefined;
    }

    getQuote(id: number): Observable<Quote> {
      const response = new Subject<Quote>();
      this.pending.set(id, response);
      return response;
    }

    answer(value: Quote): void {
      const response = this.pending.get(value.id);
      if (!response) throw new Error(`No request for quote ${value.id}`);
      response.next(value);
      response.complete();
    }

    fail(id: number, err: unknown): void {
      this.pending.get(id)?.error(err);
    }
  }

  let service: ControlledQuoteService;
  let fixture: ComponentFixture<QuoteDetailComponent>;

  beforeEach(async () => {
    service = new ControlledQuoteService();
    TestBed.configureTestingModule({
      imports: [QuoteDetailComponent],
      providers: [{ provide: QuoteService, useValue: service }],
    });
    fixture = TestBed.createComponent(QuoteDetailComponent);
    await fixture.whenStable();
  });

  it('select A, select B, answer B, then answer A late: B is still shown', async () => {
    await select(fixture, 1);
    await select(fixture, 2);

    service.answer(quote(2, 'Author B'));
    await fixture.whenStable();
    expect(text(fixture)).toContain('Author B');

    service.answer(quote(1, 'Author A'));
    await fixture.whenStable();

    expect(fixture.componentInstance.quote()?.id).toBe(2);
    expect(text(fixture)).toContain('Author B');
    expect(text(fixture)).not.toContain('Author A');
  });

  it('select A, select B, answer A first: still loading B, then shows B', async () => {
    await select(fixture, 1);
    await select(fixture, 2);
    expect(service.pending.get(1)?.observed).toBe(false);

    service.answer(quote(1, 'Author A'));
    await fixture.whenStable();
    expect(fixture.componentInstance.quote()).toBeNull();
    expect(text(fixture)).toContain('Loading quote 2');

    service.answer(quote(2, 'Author B'));
    await fixture.whenStable();
    expect(text(fixture)).toContain('Author B');
    expect(text(fixture)).not.toContain('Author A');
  });

  it('a late error for A does not replace B', async () => {
    await select(fixture, 1);
    await select(fixture, 2);
    service.answer(quote(2, 'Author B'));
    service.fail(1, new AppError({ kind: 'not-found', status: 404, message: NOT_FOUND_MESSAGE }));
    await fixture.whenStable();

    expect(fixture.componentInstance.error()).toBeNull();
    expect(text(fixture)).toContain('Author B');
  });

  it('logs a non-HTTP error with console.error and shows a generic message', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boom = new TypeError('quote.text is undefined');

    await select(fixture, 3);
    service.fail(3, boom);
    await fixture.whenStable();

    expect(consoleError).toHaveBeenCalledWith(boom);
    expect(fixture.componentInstance.error()).toBe('Something went wrong while loading this quote.');
    consoleError.mockRestore();
  });
});
