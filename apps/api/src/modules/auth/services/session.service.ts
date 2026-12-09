import { BaseService, inject, injectable, TOKENS, type IClock, type Logger } from '@app/core';
import type { Session } from '@app/database';
import type { ApiConfig } from '../../../config/api-env.js';
import { InvalidTokenError } from '../auth.errors.js';
import { SessionRepository } from '../repositories/session.repository.js';
import { SecureTokens } from './secure-tokens.js';

/** Where a request came from; stored on the session for the user's device list. */
export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface IssuedSession {
  sessionId: string;
  userId: string;
  /** `<sessionId>.<secret>`; goes to the client in an httpOnly cookie. */
  refreshToken: string;
  expiresAt: Date;
}

const MAX_TOKEN_LENGTH = 200;

/**
 * Rotating refresh-token sessions. Every refresh swaps the token; presenting
 * an old token again (a sign it was stolen) revokes the whole session.
 */
@injectable()
export class SessionService extends BaseService {
  private readonly ttlMs: number;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    private readonly sessions: SessionRepository,
    private readonly tokens: SecureTokens,
  ) {
    super(logger);
    this.ttlMs = config.get('REFRESH_TOKEN_TTL');
  }

  async start(userId: string, meta: ClientMeta): Promise<IssuedSession> {
    const secret = this.tokens.generate();
    const expiresAt = this.expiry();
    const session = await this.sessions.create({
      userId,
      refreshTokenHash: this.tokens.hash(secret),
      ip: meta.ip,
      userAgent: meta.userAgent,
      expiresAt,
    });
    return { sessionId: session.id, userId, refreshToken: `${session.id}.${secret}`, expiresAt };
  }

  async rotate(refreshToken: string): Promise<IssuedSession> {
    const { session, secret } = await this.load(refreshToken);
    const now = this.clock.now();
    if (session.revokedAt !== null || session.expiresAt <= now) throw this.invalid();

    if (!this.tokens.matches(secret, session.refreshTokenHash)) {
      await this.sessions.revoke(session.id, now);
      this.logger.warn(
        { sessionId: session.id, userId: session.userId },
        'refresh token reuse detected, session revoked',
      );
      throw this.invalid();
    }

    const nextSecret = this.tokens.generate();
    const expiresAt = this.expiry();
    const rotated = await this.sessions.rotate(
      session.id,
      session.refreshTokenHash,
      this.tokens.hash(nextSecret),
      expiresAt,
    );
    if (!rotated) {
      // Another request rotated this token first: same treatment as reuse.
      await this.sessions.revoke(session.id, now);
      throw this.invalid();
    }
    return {
      sessionId: session.id,
      userId: session.userId,
      refreshToken: `${session.id}.${nextSecret}`,
      expiresAt,
    };
  }

  /** Logout: revokes the session if the token is current. Unknown tokens are ignored. */
  async end(refreshToken: string): Promise<void> {
    try {
      const { session, secret } = await this.load(refreshToken);
      if (this.tokens.matches(secret, session.refreshTokenHash)) {
        await this.sessions.revoke(session.id, this.clock.now());
      }
    } catch (error) {
      if (!(error instanceof InvalidTokenError)) throw error;
    }
  }

  async revoke(sessionId: string): Promise<void> {
    await this.sessions.revoke(sessionId, this.clock.now());
  }

  /** Signs the user out everywhere (password reset, account disabled). */
  revokeAll(userId: string): Promise<number> {
    return this.sessions.revokeAllForUser(userId, this.clock.now());
  }

  private async load(refreshToken: string): Promise<{ session: Session; secret: string }> {
    const dot = refreshToken.indexOf('.');
    if (dot < 1 || dot === refreshToken.length - 1 || refreshToken.length > MAX_TOKEN_LENGTH) {
      throw this.invalid();
    }
    const session = await this.sessions.findById(refreshToken.slice(0, dot));
    if (session === null) throw this.invalid();
    return { session, secret: refreshToken.slice(dot + 1) };
  }

  private expiry(): Date {
    return new Date(this.clock.now().getTime() + this.ttlMs);
  }

  private invalid(): InvalidTokenError {
    return new InvalidTokenError('Session expired, please sign in again', 401);
  }
}
