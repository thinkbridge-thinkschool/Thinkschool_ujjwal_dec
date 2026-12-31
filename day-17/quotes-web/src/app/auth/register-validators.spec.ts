import {
  CONFIRM_REQUIRED_MESSAGE,
  EMAIL_FORMAT_MESSAGE,
  EMAIL_REQUIRED_MESSAGE,
  PASSWORD_LENGTH_MESSAGE,
  PASSWORD_REQUIRED_MESSAGE,
  PASSWORD_TOO_LONG_MESSAGE,
  PASSWORDS_DIFFER_MESSAGE,
  confirmPasswordError,
  registerEmailError,
  registerPasswordError,
  utf8ByteLength,
} from './register-validators';

describe('register validators', () => {
  it.each(['', '   '])('email %j is required', (value) => {
    expect(registerEmailError(value)).toBe(EMAIL_REQUIRED_MESSAGE);
  });

  it.each([
    'ada',
    'ada@',
    '@example.com',
    'ada@example',
    'ada@.example.com',
    'ada@example.',
    'a da@example.com',
    'ada@@example.com',
  ])('email %j has a bad format', (value) => {
    expect(registerEmailError(value)).toBe(EMAIL_FORMAT_MESSAGE);
  });

  it.each(['ada@example.com', '  ada@example.com ', 'first.last+tag@sub.example.co.uk'])(
    'email %j is fine',
    (value) => {
      expect(registerEmailError(value)).toBeNull();
    },
  );

  it.each(['', '        '])(
    'password %j is required (whitespace-only counts as empty)',
    (value) => {
      expect(registerPasswordError(value)).toBe(PASSWORD_REQUIRED_MESSAGE);
    },
  );

  it('password needs at least 8 characters, counted as typed', () => {
    expect(registerPasswordError('1234567')).toBe(PASSWORD_LENGTH_MESSAGE);
    expect(registerPasswordError('12345678')).toBeNull();
    expect(registerPasswordError('  pass  ')).toBeNull();
  });

  it('confirm is required and must match exactly', () => {
    expect(confirmPasswordError('secret-123', '')).toBe(CONFIRM_REQUIRED_MESSAGE);
    expect(confirmPasswordError('secret-123', 'secret-124')).toBe(PASSWORDS_DIFFER_MESSAGE);
    expect(confirmPasswordError('secret-123', 'secret-123 ')).toBe(PASSWORDS_DIFFER_MESSAGE);
    expect(confirmPasswordError('secret-123', 'secret-123')).toBeNull();
  });

  describe('max length: 72 UTF-8 bytes, as BCrypt counts', () => {
    it('counts bytes, not characters', () => {
      expect(utf8ByteLength('abc')).toBe(3);
      expect(utf8ByteLength('é')).toBe(2);
      expect(utf8ByteLength('😀')).toBe(4);
    });

    it.each([
      ['72 ASCII characters', 'a'.repeat(72)],
      ['36 × é (72 bytes)', 'é'.repeat(36)],
      ['18 emoji (72 bytes)', '😀'.repeat(18)],
    ])('accepts %s', (_label, value) => {
      expect(registerPasswordError(value)).toBeNull();
    });

    it.each([
      ['73 ASCII characters', 'a'.repeat(73)],
      ['37 × é: only 37 characters but 74 bytes', 'é'.repeat(37)],
      ['19 emoji (76 bytes)', '😀'.repeat(19)],
    ])('rejects %s with the same message as the API', (_label, value) => {
      expect(registerPasswordError(value)).toBe(PASSWORD_TOO_LONG_MESSAGE);
    });

    it('message matches the API text exactly', () => {
      expect(PASSWORD_TOO_LONG_MESSAGE).toBe('Password must be at most 72 characters');
    });
  });
});
