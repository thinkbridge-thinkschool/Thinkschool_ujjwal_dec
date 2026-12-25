import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { fromHttpError } from './app-error';

/**
 * Turns every HttpErrorResponse into a typed AppError, so components never
 * read status codes or response bodies. Other errors pass through unchanged.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) =>
  next(req).pipe(
    catchError((err: unknown) =>
      throwError(() => (err instanceof HttpErrorResponse ? fromHttpError(err) : err)),
    ),
  );
