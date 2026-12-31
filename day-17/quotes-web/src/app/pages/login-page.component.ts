import { Component, effect, inject, input, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { LoginFormComponent } from '../auth/login-form.component';
import { OpenBookIllustrationComponent } from '../illustrations/open-book.illustration';
import { safeReturnUrl } from '../auth/return-url';

@Component({
  selector: 'app-login-page',
  imports: [LoginFormComponent, RouterLink, OpenBookIllustrationComponent],
  template: `
    <section class="page login-page">
      <div class="panel">
        <p class="login-brand" aria-hidden="true">Quotes</p>
        @if (returnUrl()) {
          <p class="hint" role="status">Please log in to continue.</p>
        }
        <app-login-form />
        @if (!auth.isLoggedIn()) {
          <p class="switch">New here? <a routerLink="/register">Create an account</a></p>
        }
      </div>
      <app-open-book-illustration />
    </section>
  `,
  styles: `
    .login-page {
      max-width: 28rem;
      padding-top: var(--space-7);
    }

    /* Wide screens: form on the left, illustration beside it (hidden below 60rem). */
    @media (min-width: 60rem) {
      .login-page {
        display: grid;
        grid-template-columns: minmax(0, 28rem) minmax(0, 1fr);
        gap: var(--space-7);
        align-items: center;
        max-width: 60rem;
      }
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

    .switch {
      margin: var(--space-5) 0 0;
      text-align: center;
      color: var(--muted);
    }
  `,
})
export class LoginPageComponent {
  /** From ?returnUrl=, set by the auth guard. */
  readonly returnUrl = input<string>();
  protected readonly auth = inject(AuthService);

  constructor() {
    const auth = this.auth;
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
