import { BaseService, inject, injectable, TOKENS, type IClock, type Logger } from '@app/core';
import { Prisma, type User } from '@app/database';
import { type AuthSession, type AuthUser, type LoginDto, type RegisterDto } from '@app/shared';
import {
  AccountDisabledError,
  EmailTakenError,
  InvalidCredentialsError,
  InvalidTokenError,
} from '../auth.errors.js';
import { UserRepository } from '../repositories/user.repository.js';
import { AccessTokenService } from './access-token.service.js';
import { AccountService } from './account.service.js';
import { AuthUserMapper } from './auth-user.mapper.js';
import { PasswordHasher } from './password-hasher.js';
import type { ClientMeta } from '../../../http/client-meta.js';
import { ConsentsService } from '../../consents/consents.service.js';
import { SessionService, type IssuedSession } from './session.service.js';
import { TwoFactorService } from './two-factor.service.js';
import { AuditService } from '../../audit/audit.service.js';

/** What the controller sends back: the body, plus the refresh token for the cookie. */
export interface AuthResult {
  body: AuthSession;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const DISABLED_STATUSES: readonly User['status'][] = ['SUSPENDED', 'BANNED'];

/** Sign-up, sign-in, token refresh and sign-out. */
@injectable()
export class AuthService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly accessTokens: AccessTokenService,
    private readonly account: AccountService,
    private readonly twoFactor: TwoFactorService,
    private readonly consents: ConsentsService,
    private readonly audit: AuditService,
  ) {
    super(logger);
  }

  async register(dto: RegisterDto, meta: ClientMeta): Promise<AuthResult> {
    if ((await this.users.findByEmail(dto.email)) !== null) throw new EmailTakenError();
    let user: User;
    try {
      user = await this.users.createWithConsents(
        {
          email: dto.email,
          passwordHash: await this.hasher.hash(dto.password),
          name: dto.name ?? null,
          country: dto.country,
        },
        await this.consents.signUpConsents(meta),
      );
    } catch (error) {
      // Two sign-ups with the same email at once: the unique index decides.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new EmailTakenError();
      }
      throw error;
    }
    this.logger.info({ userId: user.id }, 'user registered');
    await this.account.sendVerification(user);
    return this.issue(user, await this.sessions.start(user.id, meta));
  }

  async login(dto: LoginDto, meta: ClientMeta): Promise<AuthResult> {
    const user = await this.users.findByEmail(dto.email);
    const valid =
      user === null
        ? await this.hasher.verifyDummy(dto.password)
        : await this.hasher.verify(user.passwordHash, dto.password);
    if (user === null || !valid) throw new InvalidCredentialsError();
    if (DISABLED_STATUSES.includes(user.status)) throw new AccountDisabledError();
    if (user.twoFactorEnabled) await this.twoFactor.verifyLogin(user, dto.totpCode);
    await this.users.recordLogin(user.id, this.clock.now());
    const session = await this.sessions.start(user.id, meta);
    await this.audit.record({
      actorId: user.id,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      ip: meta.ip,
      meta: { userAgent: meta.userAgent, twoFactor: user.twoFactorEnabled },
    });
    return this.issue(user, session);
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    const session = await this.sessions.rotate(refreshToken);
    const user = await this.users.findById(session.userId);
    if (user === null || user.deletedAt !== null || DISABLED_STATUSES.includes(user.status)) {
      await this.sessions.revoke(session.sessionId);
      throw new InvalidTokenError('Session expired, please sign in again', 401);
    }
    return this.issue(user, session);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken !== undefined) await this.sessions.end(refreshToken);
  }

  async me(userId: string): Promise<AuthUser> {
    return AuthUserMapper.toDto(await this.users.findByIdOrThrow(userId));
  }

  private async issue(user: User, session: IssuedSession): Promise<AuthResult> {
    const accessToken = await this.accessTokens.sign({
      userId: user.id,
      role: user.role,
      sessionId: session.sessionId,
    });
    return {
      body: {
        user: AuthUserMapper.toDto(user),
        accessToken,
        expiresIn: this.accessTokens.ttlSeconds,
      },
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }
}
