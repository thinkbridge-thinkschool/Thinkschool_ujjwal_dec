/** Server rules for POST /api/quotes, checked after trimming (whitespace-only counts as empty). */
export const TEXT_MAX = 1000;
export const AUTHOR_MAX = 200;

export const TEXT_MESSAGE = `text must be 1-${TEXT_MAX} characters.`;
export const AUTHOR_MESSAGE = `author must be 1-${AUTHOR_MAX} characters.`;

function lengthError(value: string, max: number, message: string): string | null {
  const length = value.trim().length;
  return length >= 1 && length <= max ? null : message;
}

/** Returns the server's message when text is invalid, otherwise null. */
export function textError(value: string): string | null {
  return lengthError(value, TEXT_MAX, TEXT_MESSAGE);
}

/** Returns the server's message when author is invalid, otherwise null. */
export function authorError(value: string): string | null {
  return lengthError(value, AUTHOR_MAX, AUTHOR_MESSAGE);
}
