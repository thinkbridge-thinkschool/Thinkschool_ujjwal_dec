import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { AuthService } from './auth.service';

export function isApiRequest(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

/** Login, refresh and logout: anonymous endpoints that carry their own credentials. */
export function isAuthRequest(url: string): boolean {
  return url.startsWith('/api/auth/');
}

/** Adds `Authorization: Bearer <token>` to /api requests when a token exists. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).accessToken();
  if (token === null || !isApiRequest(req.url)) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
