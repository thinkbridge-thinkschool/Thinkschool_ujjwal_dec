import { HttpInterceptorFn } from '@angular/common/http';

import { authInterceptor } from '../auth/auth.interceptor';
import { refreshInterceptor } from '../auth/refresh.interceptor';
import { errorInterceptor } from './error.interceptor';
import { retryInterceptor } from './retry.interceptor';

/**
 * The app's interceptors, outermost first (first to see the request, last to
 * see the response):
 *
 *   errorInterceptor  maps the FINAL outcome to AppError, once, after retries;
 *   retryInterceptor    sees raw HttpErrorResponse statuses and repeats attempts;
 *   refreshInterceptor  on a raw 401, refreshes the session once and repeats;
 *   authInterceptor     innermost, so every attempt gets the current token.
 */
export const appInterceptors: HttpInterceptorFn[] = [
  errorInterceptor,
  retryInterceptor,
  refreshInterceptor,
  authInterceptor,
];
