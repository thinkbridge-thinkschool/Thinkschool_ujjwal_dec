import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withViewTransitions } from '@angular/router';

import { routes } from './app.routes';
import { appInterceptors } from './http/interceptors';
import { onQuoteViewTransition } from './quotes/quote-transition';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideHttpClient(withFetch(), withInterceptors(appInterceptors)),
    // Route params, query params and route data are bound to component inputs.
    // View transitions: list <-> detail only, skipped under reduced motion, and
    // a plain navigation in browsers without document.startViewTransition.
    provideRouter(
      routes,
      withComponentInputBinding(),
      withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: onQuoteViewTransition }),
    ),
  ],
};
