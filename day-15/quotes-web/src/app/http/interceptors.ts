import { HttpInterceptorFn } from '@angular/common/http';

import { authInterceptor } from '../auth/auth.interceptor';
import { errorInterceptor } from './error.interceptor';
import { retryInterceptor } from './retry.interceptor';

/**
 * The app's interceptors, outermost first (first to see the request, last to
 * see the response):
 *
 *   errorInterceptor  maps the FINAL outcome to AppError, once, after retries;
 *   retryInterceptor  sees raw HttpErrorResponse statuses and repeats attempts;
 *   authInterceptor   innermost, so every attempt gets the current token.
 */
export const appInterceptors: HttpInterceptorFn[] = [
  errorInterceptor,
  retryInterceptor,
  authInterceptor,
];
