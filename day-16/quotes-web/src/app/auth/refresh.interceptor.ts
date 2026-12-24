import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';

import { AuthService } from './auth.service';
import { isApiRequest, isAuthRequest } from './auth.interceptor';

/**
 * On a 401 from an /api call (not /api/auth/*), refreshes the session once
 * and repeats the request with the new token. If the refresh fails, the
 * session is already cleared (AuthService.refresh) and the original 401 is
 * passed on, so the caller shows its "please log in" message.
 *
 * Sits just outside authInterceptor, so `next(req)` goes back through it and
 * the repeated request carries the new token.
 *
 * Concurrent 401s: AuthService.refresh() hands every caller the same
 * in-flight refresh, so N parallel 401s cause ONE POST /api/auth/refresh,
 * and each request is repeated once it succeeds. A 401 for a request sent
 * with an older token than the current one (a refresh finished meanwhile)
 * is repeated at once without refreshing again.
 */
export const refreshInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url) || isAuthRequest(req.url)) {
    return next(req);
  }
  const auth = inject(AuthService);
  const sentWith = auth.accessToken();

  return next(req).pipe(
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse) || err.status !== 401) {
        return throwError(() => err);
      }
      const current = auth.accessToken();
      if (current !== null && current !== sentWith) {
        return next(req); // someone else already refreshed
      }
      if (auth.refreshToken() === null) {
        return throwError(() => err); // never logged in, or already logged out
      }
      return auth.refresh().pipe(
        // Refresh failed: pass on the ORIGINAL 401, not the refresh call's error.
        catchError(() => throwError(() => err)),
        // Once only: a 401 on the repeated request goes straight to the caller.
        switchMap(() => next(req)),
      );
    }),
  );
};
