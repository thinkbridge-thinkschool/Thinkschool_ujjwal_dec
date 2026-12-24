import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { AuthService } from './auth.service';

function isApiRequest(url: string): boolean {
  return url === '/api' || url.startsWith('/api/');
}

/** Adds `Authorization: Bearer <token>` to /api requests when a token exists. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).accessToken();
  if (token === null || !isApiRequest(req.url)) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
