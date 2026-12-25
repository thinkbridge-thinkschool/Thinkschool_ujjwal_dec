import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { App } from './app';
import { AuthService } from './auth/auth.service';
import { fakeJwt } from './testing/test-jwt';

describe('Main navigation', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function links(root: HTMLElement): string[] {
    return [
      ...root.querySelectorAll('nav[aria-label="Main"] a, nav[aria-label="Main"] button'),
    ].map((el) => el.textContent?.trim() ?? '');
  }

  it('logged out: Home, Authors, Add quote, Log in', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(links(fixture.nativeElement)).toEqual(['Home', 'Authors', 'Add quote', 'Log in']);
  });

  it('logged in: Collections appears; Log out calls the API, then the nav is logged out again', async () => {
    const auth = TestBed.inject(AuthService);
    auth.login('me@example.com', 'pw').subscribe();
    http
      .expectOne('/api/auth/login')
      .flush({
        access_token: fakeJwt({ sub: '42', email: 'me@example.com' }),
        refresh_token: 'r',
        expires_in: 60,
      });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(links(fixture.nativeElement)).toEqual([
      'Home',
      'Authors',
      'Collections',
      'Add quote',
      'Log out',
    ]);

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('nav button')!.click();
    http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(links(fixture.nativeElement)).toEqual(['Home', 'Authors', 'Add quote', 'Log in']);
  });
});
