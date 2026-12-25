/**
 * Only same-app paths may be used as a post-login destination: "/quotes/new"
 * is fine, while "https://evil.example", "//evil.example" and "/\evil.example"
 * (which browsers treat as another host) fall back to the home page.
 */
export function safeReturnUrl(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/';
  }
  return value;
}
