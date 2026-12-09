import type { AuthSession, AuthUser, LoginDto, RegisterDto } from '@app/shared';
import { ApiClientError } from '../api/api-client';
import type { AuthApi } from '../api/auth-api';

export type SessionState =
  { status: 'loading' } | { status: 'signed-out' } | { status: 'signed-in'; user: AuthUser };

type Listener = () => void;

/**
 * Holds the signed-in user and the short-lived access token in memory (never
 * in localStorage). The refresh token stays in the API's httpOnly cookie, so a
 * page reload calls `restore()` to get a new access token.
 */
export class SessionManager {
  private state: SessionState = { status: 'loading' };
  private token: string | null = null;
  private readonly listeners = new Set<Listener>();
  private refreshing: Promise<boolean> | null = null;
  private auth: AuthApi | null = null;

  /** Wired after construction because the API clients need this manager too. */
  attach(auth: AuthApi): void {
    this.auth = auth;
  }

  get accessToken(): string | null {
    return this.token;
  }

  readonly getSnapshot = (): SessionState => this.state;

  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async register(dto: RegisterDto): Promise<AuthUser> {
    return this.apply(await this.api.register(dto));
  }

  async login(dto: LoginDto): Promise<AuthUser> {
    return this.apply(await this.api.login(dto));
  }

  /** Called on page load: signed in if the refresh cookie is still valid. */
  async restore(): Promise<void> {
    if (this.state.status === 'signed-in') return;
    await this.refresh();
  }

  /** Single-flight refresh shared by every request that got a 401. */
  readonly refresh = (): Promise<boolean> => {
    this.refreshing ??= this.api
      .refresh()
      .then((session) => {
        this.apply(session);
        return true;
      })
      .catch((error: unknown) => {
        if (error instanceof ApiClientError && error.status !== 0) this.clear();
        else if (this.state.status === 'loading') this.clear();
        return false;
      })
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  };

  async logout(): Promise<void> {
    try {
      await this.api.logout();
    } finally {
      this.clear();
    }
  }

  /** After email verification or a profile change. */
  updateUser(user: AuthUser): void {
    if (this.state.status !== 'signed-in') return;
    this.set({ status: 'signed-in', user });
  }

  private apply(session: AuthSession): AuthUser {
    this.token = session.accessToken;
    this.set({ status: 'signed-in', user: session.user });
    return session.user;
  }

  private clear(): void {
    this.token = null;
    this.set({ status: 'signed-out' });
  }

  private set(state: SessionState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  private get api(): AuthApi {
    if (this.auth === null) throw new Error('SessionManager is not attached to AuthApi');
    return this.auth;
  }
}
