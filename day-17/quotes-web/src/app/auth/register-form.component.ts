import { Component, inject, signal } from '@angular/core';
import { FieldTree, FormField, form, submit, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AppError, TOO_MANY_ATTEMPTS_MESSAGE, asAppError } from '../http/app-error';
import { AuthService } from './auth.service';
import {
  confirmPasswordError,
  registerEmailError,
  registerPasswordError,
} from './register-validators';

interface RegisterModel {
  email: string;
  password: string;
  confirmPassword: string;
}

export const EMAIL_TAKEN_MESSAGE = 'This email is already registered';
export const REGISTER_FAILED_MESSAGE = 'Could not create your account. Please try again.';
export const LOGIN_AFTER_REGISTER_FAILED_MESSAGE =
  'Your account was created, but we could not log you in. Please log in.';

const EMPTY: RegisterModel = { email: '', password: '', confirmPassword: '' };

/**
 * Same approach as LoginFormComponent (signal forms, validate(), submit()).
 * On 201 it logs in with the same credentials through AuthService and goes home.
 */
@Component({
  selector: 'app-register-form',
  imports: [FormField],
  templateUrl: './register-form.component.html',
  // Shares the login form's stylesheet, so both cards always look the same.
  styleUrl: './login-form.component.css',
})
export class RegisterFormComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  private readonly model = signal<RegisterModel>({ ...EMPTY });
  readonly registerForm = form(this.model, (p) => {
    validate(p.email, ({ value }) => {
      const message = registerEmailError(value());
      return message === null ? undefined : { kind: 'email', message };
    });
    validate(p.password, ({ value }) => {
      const message = registerPasswordError(value());
      return message === null ? undefined : { kind: 'minLength', message };
    });
    // Re-runs when either password field changes, so fixing the first one clears this error.
    validate(p.confirmPassword, ({ value, valueOf }) => {
      const message = confirmPasswordError(valueOf(p.password), value());
      return message === null ? undefined : { kind: 'match', message };
    });
  });

  /** Messages for the whole form: server errors, or a generic one. Shown in one alert. */
  readonly formErrors = signal<readonly string[]>([]);

  showError(field: FieldTree<string>): boolean {
    return field().touched() && field().invalid();
  }

  firstError(field: FieldTree<string>): string {
    return field().errors()[0]?.message ?? '';
  }

  async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.formErrors.set([]);
    await submit(this.registerForm, {
      action: async (f) => {
        const { email, password } = f().value();
        const trimmed = email.trim();
        try {
          await firstValueFrom(this.auth.register(trimmed, password));
        } catch (err: unknown) {
          this.formErrors.set(registerErrorMessages(asAppError(err)));
          return undefined;
        }
        try {
          await firstValueFrom(this.auth.login(trimmed, password));
        } catch (err: unknown) {
          // Login shares the rate-limit budget with register, so it can be the request that hits 429.
          const rateLimited = asAppError(err)?.status === 429;
          this.formErrors.set(
            rateLimited
              ? [LOGIN_AFTER_REGISTER_FAILED_MESSAGE, TOO_MANY_ATTEMPTS_MESSAGE]
              : [LOGIN_AFTER_REGISTER_FAILED_MESSAGE],
          );
          return undefined;
        }
        f().reset({ ...EMPTY });
        await this.router.navigateByUrl('/');
        return undefined;
      },
      onInvalid: (f) => {
        const firstInvalid = [f.email, f.password, f.confirmPassword].find((field) =>
          field().invalid(),
        );
        firstInvalid?.().focusBoundControl();
      },
    });
  }
}

/**
 * 409: the email is taken. 429: rate limited. 400: every message the server sent
 * (ValidationProblem `errors`). Anything else, or a non-HTTP error: one generic sentence.
 */
export function registerErrorMessages(error: AppError | null): string[] {
  if (error === null) return [REGISTER_FAILED_MESSAGE];
  if (error.status === 409) return [EMAIL_TAKEN_MESSAGE];
  if (error.status === 429) return [TOO_MANY_ATTEMPTS_MESSAGE];
  if (error.status === 400) {
    const messages = Object.values(error.fieldErrors ?? {})
      .flat()
      .map((m) => m.trim())
      .filter((m) => m.length > 0);
    return messages.length > 0 ? messages : [error.message];
  }
  return [REGISTER_FAILED_MESSAGE];
}
