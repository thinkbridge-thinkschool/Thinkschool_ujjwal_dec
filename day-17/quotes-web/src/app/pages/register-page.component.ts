import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { RegisterFormComponent } from '../auth/register-form.component';
import { OpenBookIllustrationComponent } from '../illustrations/open-book.illustration';

/** /register: same layout as the login page. guestGuard sends logged-in users home. */
@Component({
  selector: 'app-register-page',
  imports: [RegisterFormComponent, RouterLink, OpenBookIllustrationComponent],
  template: `
    <section class="page login-page">
      <div class="panel">
        <p class="login-brand" aria-hidden="true">Quotes</p>
        <app-register-form />
        <p class="switch">Already have an account? <a routerLink="/login">Log in</a></p>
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

    .switch {
      margin: var(--space-5) 0 0;
      text-align: center;
      color: var(--muted);
    }
  `,
})
export class RegisterPageComponent {}
