import { HttpErrorResponse } from '@angular/common/http';

import { UNREACHABLE_MESSAGE, describeApiError, readProblemDetails } from './api-error';

function errorResponse(body: unknown, status = 400, statusText = 'Bad Request'): HttpErrorResponse {
  return new HttpErrorResponse({ error: body, status, statusText });
}

const TITLE = 'One or more validation errors occurred.';
const SIZE_ERROR = 'size must be between 1 and 100.';

describe('readProblemDetails', () => {
  it('reads a well-formed validation ProblemDetails', () => {
    expect(
      readProblemDetails({ title: TITLE, detail: 'd', status: 400, errors: { size: [SIZE_ERROR] } }),
    ).toEqual({ title: TITLE, detail: 'd', errors: { size: [SIZE_ERROR] } });
  });

  it('returns an empty object for an object with none of the fields', () => {
    expect(readProblemDetails({ status: 404 })).toEqual({});
  });

  it.each([
    ['null', null],
    ['an empty string', ''],
    ['a number', 500],
    ['an array', [TITLE]],
  ])('returns null for %s', (_label: string, body: unknown) => {
    expect(readProblemDetails(body)).toBeNull();
  });

  it.each([
    ['a numeric title', { title: 42, detail: 'd' }, { detail: 'd' }],
    ['a non-string detail', { title: TITLE, detail: { text: 'x' } }, { title: TITLE }],
    ['errors as a string', { title: TITLE, errors: 'size is wrong' }, { title: TITLE }],
    ['errors as an array of objects', { title: TITLE, errors: [{ size: 'x' }] }, { title: TITLE }],
    ['errors with a non-array value', { title: TITLE, errors: { size: 'x' } }, { title: TITLE }],
    ['errors with a non-string message', { title: TITLE, errors: { size: [101] } }, { title: TITLE }],
  ])('drops only the bad field for %s', (_label: string, body: unknown, expected: object) => {
    expect(readProblemDetails(body)).toEqual(expected);
  });
});

describe('describeApiError with a malformed body', () => {
  it('errors as a string: does not throw and falls back to the title', () => {
    const err = errorResponse({ title: TITLE, status: 400, errors: SIZE_ERROR });
    expect(() => describeApiError(err)).not.toThrow();
    expect(describeApiError(err)).toBe('The API returned 400: One or more validation errors occurred.');
  });

  it('errors as an array of objects: does not throw and falls back to the title', () => {
    const err = errorResponse({ title: TITLE, status: 400, errors: [{ size: 'too big' }] });
    expect(() => describeApiError(err)).not.toThrow();
    expect(describeApiError(err)).toBe('The API returned 400: One or more validation errors occurred.');
  });

  it('a 500 with a title and malformed errors shows the title, not unreachable', () => {
    const title = 'An error occurred while processing your request.';
    const err = errorResponse({ title, status: 500, errors: 'boom' }, 500, 'Internal Server Error');
    const message = describeApiError(err);
    expect(message).not.toBe(UNREACHABLE_MESSAGE);
    expect(message).toBe('The API returned 500: An error occurred while processing your request.');
  });

  it('a well-formed body still shows the first validation message', () => {
    const err = errorResponse({ title: TITLE, status: 400, errors: { size: [SIZE_ERROR] } });
    expect(describeApiError(err)).toBe('The API returned 400: size must be between 1 and 100.');
  });
});
