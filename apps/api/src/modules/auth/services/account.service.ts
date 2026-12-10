import {
  BaseService,
  inject,
  injectable,
  TOKENS,
  type IClock,
  type IMailer,
  type Logger,
  type MailMessage,
} from '@app/core';
import type { AuthTokenType, User } from '@app/database';
import type { AuthUser } from '@app/shared';
import type { ApiConfig } from '../../../config/api-env.js';
import { InvalidTokenError } from '../auth.errors.js';
import { AuthTokenRepository } from '../repositories/auth-token.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { AuthEmails } from './auth-emails.js';
import { AuthUserMapper } from './auth-user.mapper.js';
import { PasswordHasher } from './password-hasher.js';
import { SecureTokens } from './secure-tokens.js';
import { SessionService } from './session.service.js';
import { AuditService } from '../../audit/audit.service.js';

const VERIFY_TTL_HOURS = 24;
const RESET_TTL_MINUTES = 60;

/** Email verification and password reset (one-time tokens sent by email). */
@injectable()
export class AccountService extends BaseService {
  private readonly webBaseUrl: string;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(TOKENS.Mailer) private readonly mailer: IMailer,
    private readonly users: UserRepository,
    private readonly authTokens: AuthTokenRepository,
    private readonly tokens: SecureTokens,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {
    super(logger);
    this.webBaseUrl = config.get('WEB_BASE_URL').replace(/\/$/, '');
  }

  async sendVerification(user: User): Promise<void> {
    const token = await this.issue(user.id, 'EMAIL_VERIFY', VERIFY_TTL_HOURS * 3_600_000);
    const link = `${this.webBaseUrl}/verify-email?token=${token}`;
    await this.deliver(AuthEmails.verifyEmail(user.email, link, VERIFY_TTL_HOURS));
  }

  async resendVerification(userId: string): Promise<void> {
    const user = await this.users.findByIdOrThrow(userId);
    if (user.emailVerifiedAt === null) await this.sendVerification(user);
  }

  async verifyEmail(token: string): Promise<AuthUser> {
    const row = await this.redeem(token, 'EMAIL_VERIFY');
    const user = await this.users.markEmailVerified(row.userId, this.clock.now());
    return AuthUserMapper.toDto(user);
  }

  /** Always succeeds from the caller's view, so it can't be used to find accounts. */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (user === null || user.status === 'SUSPENDED' || user.status === 'BANNED') {
      this.logger.debug('password reset requested for unknown or disabled account');
      return;
    }
    const token = await this.issue(user.id, 'PASSWORD_RESET', RESET_TTL_MINUTES * 60_000);
    const link = `${this.webBaseUrl}/reset-password?token=${token}`;
    await this.deliver(AuthEmails.resetPassword(user.email, link, RESET_TTL_MINUTES));
  }

  /** Sets a new password and signs the user out on every device. */
  async resetPassword(token: string, password: string): Promise<void> {
    const row = await this.redeem(token, 'PASSWORD_RESET');
    await this.users.updatePasswordHash(row.userId, await this.hasher.hash(password));
    // The reset link arrived by email, which proves the user owns the address.
    await this.users.markEmailVerified(row.userId, this.clock.now());
    const revoked = await this.sessions.revokeAll(row.userId);
    this.logger.info({ userId: row.userId, revokedSessions: revoked }, 'password reset');
    await this.audit.record({
      actorId: row.userId,
      action: 'PASSWORD_RESET',
      entity: 'User',
      entityId: row.userId,
      meta: { revokedSessions: revoked },
    });
  }

  /** Creates a token (voiding older ones of the same type) and returns the raw value. */
  private async issue(userId: string, type: AuthTokenType, ttlMs: number): Promise<string> {
    const now = this.clock.now();
    await this.authTokens.voidOpen(userId, type, now);
    const token = this.tokens.generate();
    await this.authTokens.create({
      userId,
      type,
      tokenHash: this.tokens.hash(token),
      expiresAt: new Date(now.getTime() + ttlMs),
    });
    return token;
  }

  private async redeem(token: string, type: AuthTokenType): Promise<{ userId: string }> {
    const now = this.clock.now();
    const row = await this.authTokens.findUsable(this.tokens.hash(token), type, now);
    if (row === null || !(await this.authTokens.consume(row.id, now))) {
      throw new InvalidTokenError();
    }
    return { userId: row.userId };
  }

  /** Mail problems are logged, not thrown: the user can ask for another link. */
  private async deliver(message: MailMessage): Promise<void> {
    try {
      await this.mailer.send(message);
    } catch (error) {
      this.logger.error({ err: error, subject: message.subject }, 'failed to send auth email');
    }
  }
}
