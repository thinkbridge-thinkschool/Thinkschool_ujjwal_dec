import { HttpErrorResponse } from '@angular/common/http';
import { isDevMode } from '@angular/core';

/** What went wrong, in the terms the UI cares about. */
export type AppErrorKind =
  'validation' | 'unauthorized' | 'forbidden' | 'not-found' | 'network' | 'server';

/** The RFC 9457 ProblemDetails fields the API sends (AddProblemDetails + Results.ValidationProblem). */
export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  errors?: Record<string, string[]>;
}

export const VALIDATION_MESSAGE = 'Please check what you entered and try again.';
export const UNAUTHORIZED_MESSAGE = 'Please log in to continue.';
export const FORBIDDEN_MESSAGE = 'You are not allowed to do that.';
export const NOT_FOUND_MESSAGE = 'This quote no longer exists.';
/** Dev builds also say where the API is expected; production builds never mention localhost. */
export const NETWORK_MESSAGE =
  "Can't reach the server. Check your connection and try again." +
  (isDevMode() ? ' (Dev: is the API running on http://localhost:5143?)' : '');
export const SERVER_MESSAGE = 'Something went wrong on our side. Please try again.';
/** 429 from the API's "auth" rate limit (login, register: 5 attempts a minute per client). */
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Please wait a minute and try again.';

/**
 * The one error type components see for a failed API call. The error
 * interceptor builds it from HttpErrorResponse; `message` is always a
 * sentence that is safe to show the user.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly kind: AppErrorKind;
  /** HTTP status; 0 when the server could not be reached. */
  readonly status: number;
  /** ValidationProblemDetails `errors`, keyed by field name (author, text, page, ...). */
  readonly fieldErrors?: Record<string, string[]>;
  /** The parsed ProblemDetails body, when the server sent a JSON object. */
  readonly problem?: ProblemDetails;

  constructor(init: {
    kind: AppErrorKind;
    status: number;
    message: string;
    fieldErrors?: Record<string, string[]>;
    problem?: ProblemDetails;
  }) {
    super(init.message);
    this.kind = init.kind;
    this.status = init.status;
    if (init.fieldErrors) this.fieldErrors = init.fieldErrors;
    if (init.problem) this.problem = init.problem;
  }

  /** The first server message for `field`, if any. */
  fieldError(field: string): string | undefined {
    return this.fieldErrors?.[field]?.[0];
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isValidationErrors(value: unknown): value is Record<string, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(isStringArray);
}

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Reads the ProblemDetails fields we use from an untrusted response body.
 * Each field is checked on its own and dropped if it has the wrong shape;
 * the rest are still used. Returns null when the body is not a JSON object.
 */
export function readProblemDetails(value: unknown): ProblemDetails | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const problem: ProblemDetails = {};
  if ('type' in value && typeof value.type === 'string') problem.type = value.type;
  if ('title' in value && typeof value.title === 'string') problem.title = value.title;
  if ('status' in value && typeof value.status === 'number') problem.status = value.status;
  if ('detail' in value && typeof value.detail === 'string') problem.detail = value.detail;
  if ('errors' in value && isValidationErrors(value.errors)) problem.errors = value.errors;
  return problem;
}

/**
 * True when the response is a real API ProblemDetails: Content-Type
 * application/problem+json AND a JSON object body. The API sends this for
 * every error (Program.cs UseExceptionHandler/UseStatusCodePages,
 * ServiceExtensions.cs AddProblemDetails).
 */
export function isProblemDetailsResponse(err: HttpErrorResponse): boolean {
  const contentType = err.headers?.get('Content-Type') ?? '';
  return (
    /^application\/problem\+json\b/i.test(contentType) && readProblemDetails(err.error) !== null
  );
}

/**
 * True when the request never got an answer from the API itself: status 0
 * (browser could not connect), or a 5xx that is not ProblemDetails, which is
 * the dev proxy saying the API is down (it answers 500, text/plain, empty body).
 */
export function isUnreachable(err: HttpErrorResponse): boolean {
  return err.status === 0 || (err.status >= 500 && !isProblemDetailsResponse(err));
}

function kindFor(err: HttpErrorResponse): AppErrorKind {
  const status = err.status;
  if (isUnreachable(err)) return 'network';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  if (status >= 500) return 'server';
  // 400, 422 and any other 4xx: the request itself was not acceptable.
  if (status >= 400) return 'validation';
  return 'server';
}

function messageFor(kind: AppErrorKind, problem: ProblemDetails | null): string {
  switch (kind) {
    case 'validation': {
      const firstFieldMessage = Object.values(problem?.errors ?? {})
        .flat()
        .map(nonBlank)
        .find(Boolean);
      return firstFieldMessage ?? nonBlank(problem?.detail) ?? VALIDATION_MESSAGE;
    }
    case 'unauthorized':
      return UNAUTHORIZED_MESSAGE;
    case 'forbidden':
      return FORBIDDEN_MESSAGE;
    case 'not-found':
      return NOT_FOUND_MESSAGE;
    case 'network':
      return NETWORK_MESSAGE;
    case 'server':
      return SERVER_MESSAGE;
  }
}

/** Maps an HttpErrorResponse to an AppError. Never throws, whatever the body is. */
export function fromHttpError(err: HttpErrorResponse): AppError {
  // Status 0 never reached the server: err.error is a browser ProgressEvent, not a body.
  const problem = err.status === 0 ? null : readProblemDetails(err.error);
  const kind = kindFor(err);
  const fieldErrors = kind === 'validation' && problem?.errors ? problem.errors : undefined;
  return new AppError({
    kind,
    status: err.status,
    message: messageFor(kind, problem),
    fieldErrors,
    problem: problem ?? undefined,
  });
}

/**
 * For components: the AppError behind a failed call, or null when the error
 * did not come from HTTP at all (a bug, a bad response shape...). An
 * HttpErrorResponse is mapped too, so code works even where the error
 * interceptor is not registered.
 */
export function asAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  if (err instanceof HttpErrorResponse) return fromHttpError(err);
  return null;
}
