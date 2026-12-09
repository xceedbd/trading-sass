import { BaseRepository, inject, injectable } from '@app/core';
import type { Prisma, PrismaClient, Session } from '@app/database';
import { API_TOKENS } from '../../../bootstrap/tokens.js';

/** Refresh-token sessions. Stores only the HMAC of the token. */
@injectable()
export class SessionRepository extends BaseRepository<
  Session,
  Prisma.SessionWhereInput,
  Prisma.SessionUncheckedCreateInput,
  Prisma.SessionUpdateInput,
  Prisma.SessionOrderByWithRelationInput
> {
  protected readonly entityName = 'Session';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.session);
  }

  /**
   * Swaps the token hash only if the session still holds `currentHash` and is
   * live, so two refreshes with the same token can't both succeed.
   */
  async rotate(
    id: string,
    currentHash: string,
    nextHash: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const { count } = await this.prisma.session.updateMany({
      where: { id, refreshTokenHash: currentHash, revokedAt: null },
      data: { refreshTokenHash: nextHash, expiresAt },
    });
    return count === 1;
  }

  async revoke(id: string, at: Date): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: at },
    });
  }

  async revokeAllForUser(userId: string, at: Date): Promise<number> {
    const { count } = await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: at },
    });
    return count;
  }
}
