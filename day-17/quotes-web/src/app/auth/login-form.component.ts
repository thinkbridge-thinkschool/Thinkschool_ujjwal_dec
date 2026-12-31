import { Component, inject, signal } from '@angular/core';
import { FieldTree, FormField, form, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';

import { TOO_MANY_ATTEMPTS_MESSAGE, asAppError } from '../http/app-error';
import { AuthService } from './auth.service';
import { emailError, passwordError } from './login-validators';

interface LoginModel {
  email: string;
  password: string;
}

export const WRONG_CREDENTIALS_MESSAGE = 'Wrong email or password.';

@Component({
  selector: 'app-login-form',
  imports: [FormField],
  templateUrl: './login-form.component.html',
  styleUrl: './login-form.component.css',
})
export class LoginFormComponent {
  readonly auth = inject(AuthService);

  private readonly model = signal<LoginModel>({ email: '', password: '' });
  readonly loginForm = form(this.model, (p) => {
    validate(p.email, ({ value }) => {
      const message = emailError(value());
      return message === null ? undefined : { kind: 'required', message };
    });
    validate(p.password, ({ value }) => {
      const message = passwordError(value());
      return message === null ? undefined : { kind: 'required', message };
    });
  });

  readonly formError = signal<string | null>(null);

  showError(field: FieldTree<string>): boolean {
    return field().touched() && field().invalid();
  }

  firstError(field: FieldTree<string>): string {
    return field().errors()[0]?.message ?? '';
  }

  async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    this.formError.set(null);
    await submit(this.loginForm, {
      action: async (f) => {
        const { email, password } = f().value();
        try {
          await firstValueFrom(this.auth.login(email.trim(), password));
          f().reset({ email: '', password: '' });
        } catch (err: unknown) {
          const error = asAppError(err);
          this.formError.set(
            error === null
              ? 'Could not sign in.'
              : error.status === 429
                ? TOO_MANY_ATTEMPTS_MESSAGE
                : error.kind === 'unauthorized'
                  ? WRONG_CREDENTIALS_MESSAGE
                  : error.message,
          );
        }
        return undefined;
      },
      onInvalid: (f) => {
        const firstInvalid = [f.email, f.password].find((field) => field().invalid());
        firstInvalid?.().focusBoundControl();
      },
    });
  }
}
