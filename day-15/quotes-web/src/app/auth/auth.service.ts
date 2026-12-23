import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map } from 'rxjs';

import { readJwtSubject } from './jwt';

interface LoginResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

function isLoginResponse(value: unknown): value is LoginResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'access_token' in value &&
    typeof value.access_token === 'string' &&
    value.access_token.length > 0
  );
}

/**
 * Holds the access token in memory only: a signal, never localStorage or
 * sessionStorage, so a page reload signs the user out. The token and the
 * password are never logged.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly token = signal<string | null>(null);
  private readonly signedInEmail = signal<string | null>(null);

  readonly accessToken = this.token.asReadonly();
  readonly email = this.signedInEmail.asReadonly();
  readonly isLoggedIn = computed(() => this.token() !== null);
  /** The JWT `sub` claim (the user id quotes store as ownerId), or null. For showing/hiding UI only. */
  readonly userId = computed(() => {
    const token = this.token();
    return token === null ? null : readJwtSubject(token);
  });

  login(email: string, password: string): Observable<void> {
    return this.http.post<unknown>('/api/auth/login', { email, password }).pipe(
      map((body) => {
        if (!isLoginResponse(body)) {
          throw new Error('The login response did not contain an access token.');
        }
        this.token.set(body.access_token);
        this.signedInEmail.set(email);
      }),
    );
  }

  logout(): void {
    this.token.set(null);
    this.signedInEmail.set(null);
  }
}
