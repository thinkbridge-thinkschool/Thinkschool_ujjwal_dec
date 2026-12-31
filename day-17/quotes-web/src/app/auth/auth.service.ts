import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, shareReplay, throwError, timeout } from 'rxjs';

import { injectApiUrl } from '../http/api-url';
import { readJwtSubject } from './jwt';

/** POST /api/auth/login and /api/auth/refresh both answer with this (AuthEndpoints.cs LoginResponse). */
interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

function isTokenResponse(value: unknown): value is TokenResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'access_token' in value &&
    typeof value.access_token === 'string' &&
    value.access_token.length > 0
  );
}

function refreshTokenOf(body: TokenResponse): string | null {
  return typeof body.refresh_token === 'string' && body.refresh_token.length > 0
    ? body.refresh_token
    : null;
}

/** POST /api/auth/register answers 201 with this (AuthEndpoints.cs RegisterResponse). */
export interface RegisteredUser {
  id: number;
  email: string;
}

/** How long logout waits for the server before clearing the session anyway. */
export const LOGOUT_TIMEOUT_MS = 5000;

/**
 * Holds the access token and the refresh token in memory only: signals, never
 * localStorage or sessionStorage, so a page reload signs the user out. Tokens
 * and the password are never logged.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly api = injectApiUrl();
  private readonly token = signal<string | null>(null);
  private readonly refreshTokenValue = signal<string | null>(null);
  private readonly signedInEmail = signal<string | null>(null);

  /** The refresh in flight, shared by every caller until it settles. */
  private refreshing: Observable<string> | null = null;

  readonly accessToken = this.token.asReadonly();
  readonly refreshToken = this.refreshTokenValue.asReadonly();
  readonly email = this.signedInEmail.asReadonly();
  readonly isLoggedIn = computed(() => this.token() !== null);
  /** The JWT `sub` claim (the user id quotes store as ownerId), or null. For showing/hiding UI only. */
  readonly userId = computed(() => {
    const token = this.token();
    return token === null ? null : readJwtSubject(token);
  });

  /**
   * POST /api/auth/register (AuthEndpoints.cs). Creates the account only: it
   * does not sign in, so callers follow up with login(). Answers 201 with
   * { id, email }; 409 when the email is taken; 400 ValidationProblem otherwise.
   */
  register(email: string, password: string): Observable<RegisteredUser> {
    return this.http.post<RegisteredUser>(this.api('/api/auth/register'), { email, password });
  }

  login(email: string, password: string): Observable<void> {
    return this.http.post<unknown>(this.api('/api/auth/login'), { email, password }).pipe(
      map((body) => {
        if (!isTokenResponse(body)) {
          throw new Error('The login response did not contain an access token.');
        }
        this.token.set(body.access_token);
        this.refreshTokenValue.set(refreshTokenOf(body));
        this.signedInEmail.set(email);
      }),
    );
  }

  /**
   * POST /api/auth/refresh with the refresh token; stores the new pair (the API
   * rotates the refresh token) and emits the new access token.
   *
   * Every caller while one refresh is in flight gets that same refresh: the
   * API treats a second use of a rotated refresh token as theft and revokes
   * the whole family, so two parallel refreshes would log the user out.
   * On failure the session is cleared locally and the error is passed on.
   */
  refresh(): Observable<string> {
    if (this.refreshing !== null) {
      return this.refreshing;
    }
    const refreshToken = this.refreshTokenValue();
    if (refreshToken === null) {
      return throwError(() => new Error('No refresh token.'));
    }
    this.refreshing = this.http
      .post<unknown>(this.api('/api/auth/refresh'), { refresh_token: refreshToken })
      .pipe(
        map((body) => {
          if (!isTokenResponse(body)) {
            throw new Error('The refresh response did not contain an access token.');
          }
          this.token.set(body.access_token);
          this.refreshTokenValue.set(refreshTokenOf(body));
          return body.access_token;
        }),
        catchError((err: unknown) => {
          this.clearSession();
          return throwError(() => err);
        }),
        finalize(() => (this.refreshing = null)),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    return this.refreshing;
  }

  /**
   * POST /api/auth/logout with the refresh token (the server revokes it), then
   * clears the session, also when the call fails or takes too long. Resolves
   * once the session is cleared. Without a refresh token there is nothing to
   * revoke, so the session is cleared at once.
   */
  logout(): Promise<void> {
    const refreshToken = this.refreshTokenValue();
    if (refreshToken === null) {
      this.clearSession();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.http
        .post<void>(this.api('/api/auth/logout'), { refresh_token: refreshToken })
        .pipe(
          timeout(LOGOUT_TIMEOUT_MS),
          finalize(() => {
            this.clearSession();
            resolve();
          }),
        )
        .subscribe({ error: () => undefined });
    });
  }

  /** Forgets everything locally (no server call): after a failed refresh, or by logout(). */
  clearSession(): void {
    this.token.set(null);
    this.refreshTokenValue.set(null);
    this.signedInEmail.set(null);
  }
}
