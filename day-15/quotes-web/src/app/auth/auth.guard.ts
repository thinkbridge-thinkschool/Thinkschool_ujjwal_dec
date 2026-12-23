import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from './auth.service';

/**
 * Lets logged-in users through; everyone else goes to /login with the page
 * they wanted as ?returnUrl=, so the login page can send them back.
 * The token is only held in memory, so a page refresh always lands here logged out.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  if (inject(AuthService).isLoggedIn()) {
    return true;
  }
  return inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};
