import { BaseRepository, inject, injectable } from '@app/core';
import type { ConsentType, Prisma, PrismaClient, User } from '@app/database';
import { API_TOKENS } from '../../../bootstrap/tokens.js';

export interface NewUser {
  email: string;
  passwordHash: string;
  name: string | null;
  country: string;
}

export interface NewConsent {
  type: ConsentType;
  version: string;
  ip: string | null;
  userAgent: string | null;
}

@injectable()
export class UserRepository extends BaseRepository<
  User,
  Prisma.UserWhereInput,
  Prisma.UserCreateInput,
  Prisma.UserUpdateInput,
  Prisma.UserOrderByWithRelationInput
> {
  protected readonly entityName = 'User';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.user);
  }

  /** Active (not soft-deleted) user by email. Emails are stored lower-case. */
  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findFirst({ where: { email, deletedAt: null } });
  }

  /** Creates the user and their sign-up consents in one statement (atomic). */
  createWithConsents(user: NewUser, consents: NewConsent[]): Promise<User> {
    return this.prisma.user.create({ data: { ...user, consents: { create: consents } } });
  }

  /** Marks the email verified; a pending account becomes active. */
  async markEmailVerified(id: string, at: Date): Promise<User> {
    const user = await this.findByIdOrThrow(id);
    return this.prisma.user.update({
      where: { id },
      data: {
        emailVerifiedAt: user.emailVerifiedAt ?? at,
        ...(user.status === 'PENDING_VERIFICATION' ? { status: 'ACTIVE' } : {}),
      },
    });
  }

  async recordLogin(id: string, at: Date): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { lastLoginAt: at } });
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { passwordHash } });
  }

  /** Stores a new (encrypted) TOTP secret; 2FA stays off until a code confirms it. */
  async setPendingTwoFactor(id: string, encryptedSecret: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { twoFactorSecret: encryptedSecret, twoFactorEnabled: false, twoFactorLastStep: null },
    });
  }

  async enableTwoFactor(id: string, step: number): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { twoFactorEnabled: true, twoFactorLastStep: step },
    });
  }

  async disableTwoFactor(id: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastStep: null },
    });
  }

  /** Records a used TOTP step. False if this or a later step was already used (replay). */
  async claimTotpStep(id: string, step: number): Promise<boolean> {
    const { count } = await this.prisma.user.updateMany({
      where: { id, OR: [{ twoFactorLastStep: null }, { twoFactorLastStep: { lt: step } }] },
      data: { twoFactorLastStep: step },
    });
    return count === 1;
  }
}
