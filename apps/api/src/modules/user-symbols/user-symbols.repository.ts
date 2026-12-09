import { inject, injectable } from '@app/core';
import type { PrismaClient } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

/** Symbol names for the selection screen (selection rows live in @app/billing). */
@injectable()
export class UserSymbolsRepository {
  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  async names(ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.symbol.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }
}
