import { inject, injectable } from '@app/core';
import type { AppSetting, Prisma, PrismaClient } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

/**
 * Key/value app settings. Not a `BaseRepository`: the table is keyed by
 * `key`, not `id`, and only ever read or upserted whole.
 */
@injectable()
export class SettingsRepository {
  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {}

  find(key: string): Promise<AppSetting | null> {
    return this.prisma.appSetting.findUnique({ where: { key } });
  }

  async upsert(key: string, value: Prisma.InputJsonValue, updatedBy: string | null): Promise<void> {
    await this.prisma.appSetting.upsert({
      where: { key },
      create: { key, value, updatedBy },
      update: { value, updatedBy },
    });
  }
}
