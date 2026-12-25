/**
 * The API rejects blank credentials with string.IsNullOrWhiteSpace, so the
 * client checks emptiness after trimming (whitespace-only counts as empty).
 * Only the check trims: the password is sent exactly as typed.
 */
export const EMAIL_MESSAGE = 'Enter your email.';
export const PASSWORD_MESSAGE = 'Enter your password.';

function blankError(value: string, message: string): string | null {
  return value.trim().length === 0 ? message : null;
}

/** Returns the message when email is empty or whitespace-only, otherwise null. */
export function emailError(value: string): string | null {
  return blankError(value, EMAIL_MESSAGE);
}

/** Returns the message when password is empty or whitespace-only, otherwise null. */
export function passwordError(value: string): string | null {
  return blankError(value, PASSWORD_MESSAGE);
}
