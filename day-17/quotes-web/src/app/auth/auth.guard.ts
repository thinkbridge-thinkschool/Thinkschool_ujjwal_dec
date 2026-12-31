import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router, UrlTree } from '@angular/router';

import { AuthService } from './auth.service';

/** /login?returnUrl=<url>, so the login page can send the user back afterwards. */
function loginRedirect(returnUrl: string): UrlTree {
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl } });
}

/**
 * Lets logged-in users through; everyone else goes to /login with the page
 * they wanted as ?returnUrl=, so the login page can send them back.
 * The token is only held in memory, so a page refresh always lands here logged out.
 */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthService).isLoggedIn() ? true : loginRedirect(state.url);

/**
 * The same check, run while the router is still MATCHING the URL, i.e.
 * before a lazy route's loadComponent() is called. A logged-out user is
 * redirected without ever downloading the guarded page's chunk.
 *
 * It returns a UrlTree, never `false`: with `false` the router would try the
 * next route, and /quotes/new would fall through to /quotes/:id with id "new".
 */
export const authMatchGuard: CanMatchFn = (_route, segments) => {
  if (inject(AuthService).isLoggedIn()) {
    return true;
  }
  // canMatch gets no RouterStateSnapshot; the navigation in flight has the full URL (with query).
  const router = inject(Router);
  const navigation = router.currentNavigation();
  const returnUrl = navigation
    ? router.serializeUrl(navigation.extractedUrl)
    : `/${segments.map((s) => s.path).join('/')}`;
  return loginRedirect(returnUrl);
};

/**
 * The opposite check, for pages only a logged-out visitor needs (/register):
 * a logged-in user is sent to the home page. As a canMatch guard it runs
 * before the page's chunk is downloaded, like authMatchGuard.
 */
export const guestGuard: CanActivateFn = () =>
  inject(AuthService).isLoggedIn() ? inject(Router).createUrlTree(['/']) : true;

/** guestGuard for canMatch. Returns a UrlTree (never false), so no other route can match instead. */
export const guestMatchGuard: CanMatchFn = () =>
  inject(AuthService).isLoggedIn() ? inject(Router).createUrlTree(['/']) : true;
