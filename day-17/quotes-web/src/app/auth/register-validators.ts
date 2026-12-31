/**
 * Client-side checks for the register form. They mirror the API's rules
 * (AuthEndpoints.cs RegisterValidation) so most mistakes are caught before a
 * request; the server still has the final say and its 400 messages are shown.
 * Only the checks trim: the password is sent exactly as typed.
 */
import { EMAIL_MESSAGE } from './login-validators';

export const MIN_PASSWORD_LENGTH = 8;
/** BCrypt (the API's hasher) only uses the first 72 bytes, so the API refuses longer passwords. */
export const MAX_PASSWORD_BYTES = 72;

export const EMAIL_REQUIRED_MESSAGE = EMAIL_MESSAGE;
export const EMAIL_FORMAT_MESSAGE = 'Enter a valid email address, like name@example.com.';
export const PASSWORD_REQUIRED_MESSAGE = 'Choose a password.';
export const PASSWORD_LENGTH_MESSAGE = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
/** Same text as the API (AuthEndpoints.cs RegisterValidation.PasswordTooLong). */
export const PASSWORD_TOO_LONG_MESSAGE = 'Password must be at most 72 characters';
export const CONFIRM_REQUIRED_MESSAGE = 'Type your password again.';
export const PASSWORDS_DIFFER_MESSAGE = 'The passwords do not match.';

/** Something@something.tld: no spaces, one @, a dot in the domain (not at either end). */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

/** Required, then email format (after trimming, as the API trims). */
export function registerEmailError(value: string): string | null {
  const email = value.trim();
  if (email.length === 0) return EMAIL_REQUIRED_MESSAGE;
  return EMAIL_PATTERN.test(email) ? null : EMAIL_FORMAT_MESSAGE;
}

const utf8 = new TextEncoder();

/** Length in UTF-8 bytes, as BCrypt counts it: "é" is 2, most emoji 4. */
export function utf8ByteLength(value: string): number {
  return utf8.encode(value).length;
}

/**
 * Required (whitespace-only counts as empty, as in login), then at least 8
 * characters as typed, then at most 72 UTF-8 bytes.
 */
export function registerPasswordError(value: string): string | null {
  if (value.trim().length === 0) return PASSWORD_REQUIRED_MESSAGE;
  if (value.length < MIN_PASSWORD_LENGTH) return PASSWORD_LENGTH_MESSAGE;
  return utf8ByteLength(value) > MAX_PASSWORD_BYTES ? PASSWORD_TOO_LONG_MESSAGE : null;
}

/** Required, then must equal the password exactly (no trimming). */
export function confirmPasswordError(password: string, confirm: string): string | null {
  if (confirm.length === 0) return CONFIRM_REQUIRED_MESSAGE;
  return confirm === password ? null : PASSWORDS_DIFFER_MESSAGE;
}
