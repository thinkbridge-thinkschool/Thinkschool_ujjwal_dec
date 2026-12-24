import { Routes } from '@angular/router';

import { authGuard, authMatchGuard } from './auth/auth.guard';
import { HomePageComponent } from './pages/home-page.component';
import { canonicalQuoteIdGuard } from './quotes/quote-id';

/**
 * Home stays eager: it is the landing page and the '**' fallback, so it is
 * needed on almost every first load; lazy-loading it would only add a
 * second, sequential request before the first paint.
 * Every other page is its own lazy chunk (loadComponent + dynamic import).
 */
export const routes: Routes = [
  { path: '', component: HomePageComponent, title: 'Quotes' },
  {
    path: 'login',
    loadComponent: () => import('./pages/login-page.component').then((m) => m.LoginPageComponent),
    title: 'Log in · Quotes',
  },
  {
    path: 'quotes/new',
    loadComponent: () =>
      import('./pages/create-quote-page.component').then((m) => m.CreateQuotePageComponent),
    // canMatch runs before the chunk is downloaded; canActivate is kept as before.
    canMatch: [authMatchGuard],
    canActivate: [authGuard],
    data: { variant: 'signal' },
    title: 'Add a quote · Quotes',
  },
  {
    path: 'quotes/new/reactive',
    loadComponent: () =>
      import('./pages/create-quote-page.component').then((m) => m.CreateQuotePageComponent),
    canMatch: [authMatchGuard],
    canActivate: [authGuard],
    data: { variant: 'reactive' },
    title: 'Add a quote (Reactive Forms) · Quotes',
  },
  {
    // :id is the API quote's "id" field; the page validates it before any request.
    path: 'quotes/:id',
    loadComponent: () =>
      import('./pages/quote-detail-page.component').then((m) => m.QuoteDetailPageComponent),
    // "007" -> /quotes/7 (replaceUrl) before the chunk loads or any request is sent.
    canActivate: [canonicalQuoteIdGuard],
    title: 'Quote · Quotes',
  },
  { path: '**', redirectTo: '' },
];
