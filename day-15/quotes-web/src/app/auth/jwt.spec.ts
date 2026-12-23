import { fakeJwt } from '../testing/test-jwt';
import { readJwtSubject } from './jwt';

describe('readJwtSubject', () => {
  it('reads the sub claim', () => {
    expect(readJwtSubject(fakeJwt({ sub: '42', email: 'ada@example.com' }))).toBe('42');
  });

  it('handles base64url characters and UTF-8 in the payload', () => {
    // "~~~" and "ü" produce "-"/"_" and multi-byte characters in the encoded payload.
    expect(readJwtSubject(fakeJwt({ sub: '7', name: '~~~ü?>' }).replace(/=/g, ''))).toBe('7');
  });

  it.each([
    ['not a JWT', 'abc'],
    ['bad base64', 'a.!!!.c'],
    ['payload is not JSON', `a.${btoa('nope')}.c`],
    ['no sub', fakeJwt({ email: 'ada@example.com' })],
    ['numeric sub', fakeJwt({ sub: 42 })],
    ['empty sub', fakeJwt({ sub: '' })],
  ])('returns null for %s', (_label: string, token: string) => {
    expect(readJwtSubject(token)).toBeNull();
  });
});
