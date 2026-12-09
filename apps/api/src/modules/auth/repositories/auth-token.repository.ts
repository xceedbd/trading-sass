import { BaseRepository, inject, injectable } from '@app/core';
import type { AuthToken, AuthTokenType, Prisma, PrismaClient } from '@app/database';
import { API_TOKENS } from '../../../bootstrap/tokens.js';

/** One-time tokens (email verification, password reset). Stores only the HMAC. */
@injectable()
export class AuthTokenRepository extends BaseRepository<
  AuthToken,
  Prisma.AuthTokenWhereInput,
  Prisma.AuthTokenUncheckedCreateInput,
  Prisma.AuthTokenUpdateInput,
  Prisma.AuthTokenOrderByWithRelationInput
> {
  protected readonly entityName = 'AuthToken';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.authToken);
  }

  /** Unused, unexpired token of this type with this hash. */
  findUsable(tokenHash: string, type: AuthTokenType, now: Date): Promise<AuthToken | null> {
    return this.prisma.authToken.findFirst({
      where: { tokenHash, type, usedAt: null, expiresAt: { gt: now } },
    });
  }

  /** Marks the token used. Returns false if it was already used (lost a race). */
  async consume(id: string, at: Date): Promise<boolean> {
    const { count } = await this.prisma.authToken.updateMany({
      where: { id, usedAt: null },
      data: { usedAt: at },
    });
    return count === 1;
  }

  /** Voids every open token of this type for the user (a new one replaces them). */
  async voidOpen(userId: string, type: AuthTokenType, at: Date): Promise<void> {
    await this.prisma.authToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: at },
    });
  }
}
