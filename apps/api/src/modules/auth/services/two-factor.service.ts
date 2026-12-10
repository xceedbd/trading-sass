import {
  BaseService,
  ConflictError,
  inject,
  injectable,
  SecretBox,
  TOKENS,
  type IClock,
  type Logger,
} from '@app/core';
import type { User } from '@app/database';
import type { AuthUser, TwoFactorSetup } from '@app/shared';
import type { ApiConfig } from '../../../config/api-env.js';
import { InvalidCredentialsError, TwoFactorRequiredError } from '../auth.errors.js';
import { UserRepository } from '../repositories/user.repository.js';
import { AuthUserMapper } from './auth-user.mapper.js';
import { PasswordHasher } from './password-hasher.js';
import { Totp } from './totp.js';
import { AuditService } from '../../audit/audit.service.js';

/**
 * TOTP two-factor auth: setup (secret + QR link), enable with a first code,
 * check at login, disable with password + code. Seeds are AES-GCM encrypted.
 */
@injectable()
export class TwoFactorService extends BaseService {
  private readonly issuer: string;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    private readonly box: SecretBox,
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly audit: AuditService,
  ) {
    super(logger);
    this.issuer = config.get('TOTP_ISSUER');
  }

  async setup(userId: string): Promise<TwoFactorSetup> {
    const user = await this.users.findByIdOrThrow(userId);
    if (user.twoFactorEnabled) throw new ConflictError('Two-factor authentication is already on');
    const secret = Totp.generateSecret();
    await this.users.setPendingTwoFactor(user.id, this.box.encrypt(secret));
    return { secret, otpauthUrl: Totp.otpauthUrl(secret, user.email, this.issuer) };
  }

  async enable(userId: string, code: string): Promise<AuthUser> {
    const user = await this.users.findByIdOrThrow(userId);
    if (user.twoFactorEnabled) throw new ConflictError('Two-factor authentication is already on');
    if (user.twoFactorSecret === null) throw new ConflictError('Start two-factor setup first');
    const step = Totp.verify(this.box.decrypt(user.twoFactorSecret), code, this.clock.now());
    if (step === null) throw new TwoFactorRequiredError('Invalid two-factor code');
    this.logger.info({ userId }, 'two-factor enabled');
    const updated = await this.users.enableTwoFactor(user.id, step);
    await this.audit.record({
      actorId: userId,
      action: 'TWO_FACTOR_ON',
      entity: 'User',
      entityId: userId,
    });
    return AuthUserMapper.toDto(updated);
  }

  async disable(userId: string, code: string, password: string): Promise<AuthUser> {
    const user = await this.users.findByIdOrThrow(userId);
    if (!user.twoFactorEnabled) throw new ConflictError('Two-factor authentication is off');
    if (!(await this.hasher.verify(user.passwordHash, password))) {
      throw new InvalidCredentialsError();
    }
    await this.check(user, code);
    this.logger.info({ userId }, 'two-factor disabled');
    const updated = await this.users.disableTwoFactor(user.id);
    await this.audit.record({
      actorId: userId,
      action: 'TWO_FACTOR_OFF',
      entity: 'User',
      entityId: userId,
    });
    return AuthUserMapper.toDto(updated);
  }

  /** Login step for accounts with 2FA on. Each code works once. */
  async verifyLogin(user: User, code: string | undefined): Promise<void> {
    if (code === undefined) throw new TwoFactorRequiredError();
    await this.check(user, code);
  }

  /**
   * Re-confirms a signed-in user for a sensitive step (turning on auto
   * trading): 2FA must be on and the code valid (each code works once).
   */
  async confirm(userId: string, code: string): Promise<'OK' | 'NOT_ENABLED' | 'INVALID'> {
    const user = await this.users.findByIdOrThrow(userId);
    if (!user.twoFactorEnabled) return 'NOT_ENABLED';
    try {
      await this.check(user, code);
      return 'OK';
    } catch (error) {
      if (error instanceof TwoFactorRequiredError) return 'INVALID';
      throw error;
    }
  }

  private async check(user: User, code: string): Promise<void> {
    if (user.twoFactorSecret === null) throw new TwoFactorRequiredError('Invalid two-factor code');
    const step = Totp.verify(
      this.box.decrypt(user.twoFactorSecret),
      code,
      this.clock.now(),
      user.twoFactorLastStep,
    );
    if (step === null || !(await this.users.claimTotpStep(user.id, step))) {
      throw new TwoFactorRequiredError('Invalid two-factor code');
    }
  }
}
