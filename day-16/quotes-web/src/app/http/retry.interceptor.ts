import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { InjectionToken, inject } from '@angular/core';
import { defer, retry, throwError, timer } from 'rxjs';

import { isUnreachable } from './app-error';

export interface RetryConfig {
  /** Retries after the first attempt. */
  maxRetries: number;
  /** Delay before the first retry; each later retry waits twice as long. */
  baseDelayMs: number;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = { maxRetries: 2, baseDelayMs: 300 };

/** Override in tests (or per environment) with `{ provide: RETRY_CONFIG, useValue: ... }`. */
export const RETRY_CONFIG = new InjectionToken<RetryConfig>('RETRY_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_RETRY_CONFIG,
});

/** Safe to repeat: the server state cannot change twice. */
const RETRYABLE_METHODS = new Set(['GET', 'HEAD']);

/** 502/503/504 = a gateway or the server said "try later", even with a ProblemDetails body. */
const TRANSIENT_STATUSES = new Set([502, 503, 504]);

/**
 * Worth another try: the API could not be reached (status 0, or the dev
 * proxy's non-ProblemDetails 5xx), or 502/503/504. A real API 500 with
 * ProblemDetails is a bug on the server, so it is never retried.
 */
export function isTransient(err: unknown): boolean {
  return (
    err instanceof HttpErrorResponse && (isUnreachable(err) || TRANSIENT_STATUSES.has(err.status))
  );
}

/**
 * Retries GET/HEAD on transient failures with exponential backoff
 * (300 ms, then 600 ms by default). Everything else fails straight away.
 *
 * Cancellation: the backoff is an RxJS timer inside the same subscription,
 * so when a caller unsubscribes (switchMap moving on, a component being
 * destroyed) the pending timer and any later attempt are dropped.
 */
export const retryInterceptor: HttpInterceptorFn = (req, next) => {
  if (!RETRYABLE_METHODS.has(req.method)) {
    return next(req);
  }
  const { maxRetries, baseDelayMs } = inject(RETRY_CONFIG);
  // defer: each attempt runs the interceptors after this one again (the auth
  // header is read from the current token, not the one from the first try).
  return defer(() => next(req)).pipe(
    retry({
      count: maxRetries,
      delay: (err: unknown, retryCount: number) =>
        isTransient(err) ? timer(baseDelayMs * 2 ** (retryCount - 1)) : throwError(() => err),
    }),
  );
};
