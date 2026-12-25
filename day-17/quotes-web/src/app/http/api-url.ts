import { InjectionToken, inject } from '@angular/core';

import { environment } from '../../environments/environment';

/**
 * Origin of the Quotes API, e.g. "https://quotes-api.<env>.azurecontainerapps.io".
 * Empty in dev and tests: requests stay relative ("/api/...") and go through the
 * dev proxy. Tests override it with `{ provide: API_BASE_URL, useValue: '...' }`.
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl,
});

/** "" stays "", anything else becomes its origin: no path, no trailing slash. */
export function normalizeApiBase(base: string): string {
  const trimmed = base.trim();
  return trimmed === '' ? '' : new URL(trimmed).origin;
}

/** For services: `private readonly api = injectApiUrl();` then `this.api('/api/quotes')`. */
export function injectApiUrl(): (path: string) => string {
  const base = normalizeApiBase(inject(API_BASE_URL));
  return (path) => `${base}${path}`;
}

/**
 * The "/api/..." path of `url` if it is a call to OUR API, else null.
 *
 * - Base "" (dev/tests): only relative "/api" URLs count, as before.
 * - Base set (production): only absolute URLs whose parsed ORIGIN equals the
 *   API's count. A relative "/api" URL (the static site itself), another host,
 *   a look-alike host ("https://quotes-api.example.evil.net"), "user@host"
 *   tricks or http instead of https all return null, so the Bearer token is
 *   never sent anywhere but the API.
 */
export function apiPathOf(url: string, base: string): string | null {
  let path: string;
  if (base === '') {
    if (url.startsWith('//')) return null; // protocol-relative = another host
    path = url.split(/[?#]/, 1)[0];
  } else {
    let parsed: URL;
    try {
      parsed = new URL(url); // throws for relative URLs: those are not the API in production
    } catch {
      return null;
    }
    if (parsed.origin !== base) return null;
    path = parsed.pathname;
  }
  return path === '/api' || path.startsWith('/api/') ? path : null;
}

/** For interceptors: is this request for our API, and is it one of /api/auth/*? */
export function injectApiMatcher(): {
  isApi: (url: string) => boolean;
  isAuth: (url: string) => boolean;
} {
  const base = normalizeApiBase(inject(API_BASE_URL));
  return {
    isApi: (url) => apiPathOf(url, base) !== null,
    isAuth: (url) => apiPathOf(url, base)?.startsWith('/api/auth/') ?? false,
  };
}
