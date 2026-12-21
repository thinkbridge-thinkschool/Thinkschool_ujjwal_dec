import { HttpErrorResponse } from '@angular/common/http';

interface ProblemDetails {
  title?: string;
  detail?: string;
  errors?: Record<string, string[]>;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isValidationErrors(value: unknown): value is Record<string, string[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const messages: unknown[] = Object.values(value);
  return messages.every(isStringArray);
}

/**
 * Reads the ProblemDetails fields we use from an untrusted response body.
 * Each field is checked on its own: title and detail are kept only when they
 * are strings, errors only when it is an object whose values are all string
 * arrays. A field that fails its check is dropped; the rest are still used.
 * Returns null when the body is not a JSON object at all.
 */
export function readProblemDetails(value: unknown): ProblemDetails | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const problem: ProblemDetails = {};
  if ('title' in value && typeof value.title === 'string') {
    problem.title = value.title;
  }
  if ('detail' in value && typeof value.detail === 'string') {
    problem.detail = value.detail;
  }
  if ('errors' in value && isValidationErrors(value.errors)) {
    problem.errors = value.errors;
  }
  return problem;
}

export const UNREACHABLE_MESSAGE = 'Could not reach the API. Is it running on http://localhost:5143?';

/** Turns an HttpClient error into a one-line message for the page. */
export function describeApiError(err: HttpErrorResponse): string {
  const problem = readProblemDetails(err.error);

  // Status 0 = browser could not connect. 502/503/504, or any 5xx without a
  // ProblemDetails title, is the dev proxy reporting that the API is down.
  const unreachable =
    err.status === 0 ||
    err.status === 502 ||
    err.status === 503 ||
    err.status === 504 ||
    (err.status >= 500 && !problem?.title);
  if (unreachable) {
    return UNREACHABLE_MESSAGE;
  }

  const firstValidationError = Object.values(problem?.errors ?? {}).flat()[0];
  const reason = (firstValidationError ?? problem?.detail ?? problem?.title ?? err.statusText ?? '')
    .trim()
    .replace(/\.+$/, '');
  return `The API returned ${err.status}${reason ? `: ${reason}` : ''}.`;
}
