import { inject } from '@angular/core';
import { CanActivateFn, RedirectCommand, Router } from '@angular/router';

/**
 * The largest id the API can ever route to. QuoteEndpoints.cs maps
 * GET /api/quotes/{id:int}; ASP.NET Core's `int` route constraint parses the
 * segment as System.Int32, so anything above Int32.MaxValue never matches.
 */
export const MAX_QUOTE_ID = 2_147_483_647;

/**
 * The :id route param as the API's quote "id", or null when it is not one.
 *
 * Accepted: ASCII digits only, leading zeros allowed ("007", "0000000007"),
 * with a numeric value of 1..Int32.MaxValue. The API's int.TryParse accepts
 * leading zeros too (contract test i), so the frontend must not refuse them.
 *
 * Rejected although the API's route would match them (contract test j):
 * a sign ("+7", "-7") or surrounding whitespace (" 7"). No link the app
 * creates ever looks like that, "-7" and "0" can never be a quote (ids start
 * at 1), and allowing "+"/" " in a URL path for no user benefit only adds
 * odd URLs that the canonical redirect would then have to clean up.
 */
export function parseQuoteId(value: string | null | undefined): number | null {
  if (value == null || !/^\d+$/.test(value)) {
    return null;
  }
  const digits = value.replace(/^0+/, '');
  // Length check first, so 20-digit strings never go through Number().
  if (digits.length === 0 || digits.length > 10) {
    return null;
  }
  const id = Number(digits);
  return id <= MAX_QUOTE_ID ? id : null;
}

/**
 * canActivate for quotes/:id: a valid but non-canonical id ("007") is
 * redirected to /quotes/7 (replacing the history entry), so the URL, the
 * heading, the single API call and the view-transition name all use 7.
 * Runs before the page chunk loads, so "007" never sends a request.
 * Invalid ids pass through: the page shows its invalid-id message.
 */
export const canonicalQuoteIdGuard: CanActivateFn = (route, state) => {
  const raw = route.paramMap.get('id');
  const id = parseQuoteId(raw);
  if (id === null || raw === String(id)) {
    return true;
  }
  const router = inject(Router);
  const current = router.parseUrl(state.url);
  const target = router.createUrlTree(['/quotes', id], {
    queryParams: current.queryParams,
    fragment: current.fragment ?? undefined,
  });
  return new RedirectCommand(target, { replaceUrl: true });
};
