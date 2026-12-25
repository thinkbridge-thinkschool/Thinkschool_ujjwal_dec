import { Component, effect, inject, input, untracked } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { LoginFormComponent } from '../auth/login-form.component';
import { safeReturnUrl } from '../auth/return-url';

@Component({
  selector: 'app-login-page',
  imports: [LoginFormComponent],
  template: `
    <section class="page login-page">
      <p class="login-brand" aria-hidden="true">Quotes</p>
      @if (returnUrl()) {
        <p class="hint" role="status">Please log in to continue.</p>
      }
      <app-login-form />
    </section>
  `,
  styles: `
    .login-page {
      max-width: 28rem;
      padding-top: var(--space-7);
    }

    .login-brand {
      margin: 0 0 var(--space-5);
      font-family: var(--font-serif);
      font-size: var(--text-hero);
      font-weight: 600;
      line-height: 1;
      text-align: center;
      letter-spacing: -0.02em;
    }

    .login-brand::after {
      content: '.';
      color: var(--accent);
    }

    .hint {
      margin: 0 0 var(--space-4);
      text-align: center;
      color: var(--muted);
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
