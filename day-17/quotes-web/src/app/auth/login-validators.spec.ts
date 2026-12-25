import { EMAIL_MESSAGE, PASSWORD_MESSAGE, emailError, passwordError } from './login-validators';

describe('login validators (blank after trimming, like the API)', () => {
  it.each([
    ['empty', ''],
    ['spaces', '    '],
    ['tabs and newlines', '\t\n '],
  ])('reject %s', (_label: string, value: string) => {
    expect(emailError(value)).toBe(EMAIL_MESSAGE);
    expect(passwordError(value)).toBe(PASSWORD_MESSAGE);
  });

  it.each([
    ['a plain value', 'ada@example.com'],
    ['a value with surrounding spaces', '  pw  '],
  ])('accept %s', (_label: string, value: string) => {
    expect(emailError(value)).toBeNull();
    expect(passwordError(value)).toBeNull();
  });
});
