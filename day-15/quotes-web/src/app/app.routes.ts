import { Routes } from '@angular/router';

import { authGuard } from './auth/auth.guard';
import { CreateQuotePageComponent } from './pages/create-quote-page.component';
import { HomePageComponent } from './pages/home-page.component';
import { LoginPageComponent } from './pages/login-page.component';
import { QuoteDetailPageComponent } from './pages/quote-detail-page.component';

export const routes: Routes = [
  { path: '', component: HomePageComponent, title: 'Quotes' },
  { path: 'login', component: LoginPageComponent, title: 'Log in · Quotes' },
  {
    path: 'quotes/new',
    component: CreateQuotePageComponent,
    canActivate: [authGuard],
    data: { variant: 'signal' },
    title: 'Add a quote · Quotes',
  },
  {
    path: 'quotes/new/reactive',
    component: CreateQuotePageComponent,
    canActivate: [authGuard],
    data: { variant: 'reactive' },
    title: 'Add a quote (Reactive Forms) · Quotes',
  },
  { path: 'quotes/:id', component: QuoteDetailPageComponent, title: 'Quote · Quotes' },
  { path: '**', redirectTo: '' },
];
