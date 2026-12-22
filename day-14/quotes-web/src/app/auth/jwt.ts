/**
 * Reads the `sub` claim (the user id, see day-12 TokenService) from a JWT's
 * payload. It does NOT verify the signature: the result is only used to decide
 * which buttons to show. The server still checks ownership on every request.
 * Returns null for anything that is not a readable JWT with a string `sub`.
 */
export function readJwtSubject(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'sub' in payload &&
      typeof payload.sub === 'string' &&
      payload.sub.length > 0
    ) {
      return payload.sub;
    }
    return null;
  } catch {
    return null;
  }
}
