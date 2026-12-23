import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { Quote } from './quote';
import { QuoteService } from './quote.service';

function quote(id: number, createdAt: string): Quote {
  return { id, author: 'A', text: 'T', createdAt, isDeleted: false, ownerId: 'o' };
}

describe('QuoteService', () => {
  let service: QuoteService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(QuoteService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('requests the page and size as query parameters', async () => {
    const result = firstValueFrom(service.getQuotes(2, 25));

    const req = http.expectOne((r) => r.url === '/api/quotes');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('size')).toBe('25');
    req.flush([]);

    expect(await result).toEqual([]);
  });

  it('marks createdAt without a timezone as UTC and leaves zoned values alone', async () => {
    const result = firstValueFrom(service.getQuotes(1, 50));

    http.expectOne((r) => r.url === '/api/quotes').flush([
      quote(1, '2026-12-10T11:01:40.163872'),
      quote(2, '2026-12-10T11:01:40Z'),
      quote(3, '2026-12-10T16:31:40+05:30'),
      quote(4, '2026-12-10T03:01:40-0800'),
    ]);

    const quotes = await result;
    expect(quotes.map((q) => q.createdAt)).toEqual([
      '2026-12-10T11:01:40.163872Z',
      '2026-12-10T11:01:40Z',
      '2026-12-10T16:31:40+05:30',
      '2026-12-10T03:01:40-0800',
    ]);
    expect(new Date(quotes[0].createdAt).toISOString()).toBe('2026-12-10T11:01:40.163Z');
  });

  it('getQuote requests one quote by id and marks createdAt as UTC', async () => {
    const result = firstValueFrom(service.getQuote(42));

    const req = http.expectOne('/api/quotes/42');
    expect(req.request.method).toBe('GET');
    req.flush(quote(42, '2026-12-10T11:01:40.163872'));

    expect((await result).createdAt).toBe('2026-12-10T11:01:40.163872Z');
  });

  it('getQuoteCount GETs /api/quotes/count and returns the number', async () => {
    const result = firstValueFrom(service.getQuoteCount());

    const req = http.expectOne('/api/quotes/count');
    expect(req.request.method).toBe('GET');
    req.flush({ count: 5 });

    expect(await result).toBe(5);
  });
});
