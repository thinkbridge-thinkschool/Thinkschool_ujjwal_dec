import { Component, effect, inject, input, untracked } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { LoginFormComponent } from '../auth/login-form.component';
import { safeReturnUrl } from '../auth/return-url';

@Component({
  selector: 'app-login-page',
  imports: [LoginFormComponent],
  template: `
    <section class="page narrow">
      @if (returnUrl()) {
        <p class="hint" role="status">Please log in to continue.</p>
      }
      <app-login-form />
    </section>
  `,
  styles: `
    .hint {
      color: #555;
    }
  `,
})
export class LoginPageComponent {
  /** From ?returnUrl=, set by the auth guard. */
  readonly returnUrl = input<string>();

  constructor() {
    const auth = inject(AuthService);
    const router = inject(Router);
    // As soon as the user is logged in, go back to where the guard stopped them.
    effect(() => {
      if (!auth.isLoggedIn()) {
        return;
      }
      const target = safeReturnUrl(this.returnUrl());
      untracked(() => void router.navigateByUrl(target));
    });
  }
}
