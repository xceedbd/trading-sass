import { EntitlementService, UserSymbolRepository, type Entitlement } from '@app/billing';
import { BaseService, inject, injectable, TOKENS, type Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import type { MySymbolsDto, UserSymbolsUpdateDto } from '@app/shared';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import { UserSymbolsRepository } from './user-symbols.repository.js';

/** The customer's followed symbols and styles, limited by the plan (F-030, FR-16 / FR-9). */
@injectable()
export class UserSymbolsService extends BaseService {
  readonly entitlements: EntitlementService;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(API_TOKENS.Prisma) prisma: PrismaClient,
    private readonly repo: UserSymbolsRepository,
  ) {
    super(logger);
    this.entitlements = new EntitlementService(new UserSymbolRepository(prisma));
  }

  async mine(userId: string): Promise<MySymbolsDto> {
    return this.toDto(await this.entitlements.forUser(userId));
  }

  /** Saves the whole list; the way a user picks what to keep after a downgrade. */
  async replace(userId: string, dto: UserSymbolsUpdateDto): Promise<MySymbolsDto> {
    const saved = await this.entitlements.replaceSelection(userId, dto.symbols);
    this.logger.info({ userId, count: dto.symbols.length }, 'symbol selection saved');
    return this.toDto(saved);
  }

  private async toDto(e: Entitlement): Promise<MySymbolsDto> {
    const names = await this.repo.names(e.symbols.map((s) => s.symbolId));
    return {
      active: e.active,
      plan: e.plan,
      mustChoose: e.overLimit,
      symbols: e.symbols.map((s) => ({ ...s, name: names.get(s.symbolId) ?? s.symbolId })),
    };
  }
}
