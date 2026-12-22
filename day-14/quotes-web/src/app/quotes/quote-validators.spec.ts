import { AUTHOR_MESSAGE, TEXT_MESSAGE, authorError, textError } from './quote-validators';

describe('textError (server rule: 1-1000 characters after trimming)', () => {
  it.each([
    ['empty', ''],
    ['whitespace-only', '   \t\n  '],
    ['1001 characters', 'a'.repeat(1001)],
    ['1001 characters with padding', `  ${'a'.repeat(1001)}  `],
  ])('rejects %s', (_label: string, value: string) => {
    expect(textError(value)).toBe(TEXT_MESSAGE);
  });

  it.each([
    ['1 character', 'a'],
    ['1000 characters', 'a'.repeat(1000)],
    ['1000 characters plus surrounding whitespace', `  ${'a'.repeat(1000)}\n`],
  ])('accepts %s', (_label: string, value: string) => {
    expect(textError(value)).toBeNull();
  });

  it('uses the same message as the server', () => {
    expect(TEXT_MESSAGE).toBe('text must be 1-1000 characters.');
  });
});

describe('authorError (server rule: 1-200 characters after trimming)', () => {
  it.each([
    ['empty', ''],
    ['whitespace-only', '    '],
    ['201 characters', 'a'.repeat(201)],
  ])('rejects %s', (_label: string, value: string) => {
    expect(authorError(value)).toBe(AUTHOR_MESSAGE);
  });

  it.each([
    ['1 character', 'a'],
    ['200 characters', 'a'.repeat(200)],
    ['200 characters plus surrounding whitespace', ` ${'a'.repeat(200)} `],
  ])('accepts %s', (_label: string, value: string) => {
    expect(authorError(value)).toBeNull();
  });

  it('uses the same message as the server', () => {
    expect(AUTHOR_MESSAGE).toBe('author must be 1-200 characters.');
  });
});
