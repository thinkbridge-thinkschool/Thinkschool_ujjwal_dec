import { Type } from '@angular/core';
import { Route } from '@angular/router';

import { routes } from './app.routes';
import { authGuard, authMatchGuard } from './auth/auth.guard';
import { CreateQuotePageComponent } from './pages/create-quote-page.component';
import { HomePageComponent } from './pages/home-page.component';
import { LoginPageComponent } from './pages/login-page.component';
import { QuoteDetailPageComponent } from './pages/quote-detail-page.component';
import { canonicalQuoteIdGuard } from './quotes/quote-id';

function route(path: string): Route {
  const found = routes.find((r) => r.path === path);
  if (!found) throw new Error(`no route ${path}`);
  return found;
}

async function load(r: Route): Promise<unknown> {
  if (!r.loadComponent) throw new Error(`${r.path} is not lazy`);
  return r.loadComponent();
}

describe('app routes', () => {
  it('keeps Home eager on the empty path', () => {
    expect(route('').component).toBe(HomePageComponent);
    expect(route('').loadComponent).toBeUndefined();
    expect(route('').title).toBe('Quotes');
  });

  it.each<[string, Type<unknown>, string]>([
    ['login', LoginPageComponent, 'Log in · Quotes'],
    ['quotes/new', CreateQuotePageComponent, 'Add a quote · Quotes'],
    ['quotes/new/reactive', CreateQuotePageComponent, 'Add a quote (Reactive Forms) · Quotes'],
    ['quotes/:id', QuoteDetailPageComponent, 'Quote · Quotes'],
  ])(
    '%s is lazy: loadComponent resolves to the right component',
    async (path, component, title) => {
      const r = route(path);
      expect(r.component).toBeUndefined();
      expect(await load(r)).toBe(component);
      expect(r.title).toBe(title);
    },
  );

  it.each([
    ['quotes/new', 'signal'],
    ['quotes/new/reactive', 'reactive'],
  ])(
    '%s keeps authGuard (canActivate), adds authMatchGuard (canMatch) and its data',
    (path, variant) => {
      const r = route(path);
      expect(r.canActivate).toEqual([authGuard]);
      expect(r.canMatch).toEqual([authMatchGuard]);
      expect(r.data).toEqual({ variant });
    },
  );

  it('login, detail and home are not auth-guarded', () => {
    for (const path of ['', 'login', 'quotes/:id']) {
      expect(route(path).canActivate ?? []).not.toContain(authGuard);
      expect(route(path).canMatch).toBeUndefined();
    }
    for (const path of ['', 'login']) {
      expect(route(path).canActivate).toBeUndefined();
    }
  });

  it('quotes/:id only canonicalises the id (007 -> 7)', () => {
    expect(route('quotes/:id').canActivate).toEqual([canonicalQuoteIdGuard]);
  });

  it("keeps the '**' fallback last, redirecting home", () => {
    expect(routes.at(-1)).toEqual({ path: '**', redirectTo: '' });
  });
});
