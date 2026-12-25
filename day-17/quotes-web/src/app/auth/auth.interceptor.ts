import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';

import { injectApiMatcher } from '../http/api-url';
import { AuthService } from './auth.service';

/**
 * Adds `Authorization: Bearer <token>` to requests for OUR API when a token
 * exists: relative /api in dev, the API's exact origin in production
 * (see apiPathOf). Never to any other origin.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).accessToken();
  if (token === null || !injectApiMatcher().isApi(req.url)) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
