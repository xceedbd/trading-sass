import { BaseRepository, inject, injectable } from '@app/core';
import type { Prisma, PrismaClient, Symbol as SymbolRow, SymbolMap } from '@app/database';
import { API_TOKENS } from '../../bootstrap/tokens.js';

export type SymbolWithMaps = SymbolRow & { maps: SymbolMap[] };

@injectable()
export class SymbolsRepository extends BaseRepository<
  SymbolRow,
  Prisma.SymbolWhereInput,
  Prisma.SymbolCreateInput,
  Prisma.SymbolUpdateInput,
  Prisma.SymbolOrderByWithRelationInput
> {
  protected readonly entityName = 'Symbol';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.symbol);
  }

  list(includeInactive: boolean): Promise<SymbolRow[]> {
    return this.prisma.symbol.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  listWithMaps(): Promise<SymbolWithMaps[]> {
    return this.prisma.symbol.findMany({
      include: { maps: { orderBy: { brokerServer: 'asc' } } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  findByName(name: string): Promise<SymbolRow | null> {
    return this.prisma.symbol.findUnique({ where: { name } });
  }
}

@injectable()
export class SymbolMapsRepository extends BaseRepository<
  SymbolMap,
  Prisma.SymbolMapWhereInput,
  Prisma.SymbolMapCreateInput,
  Prisma.SymbolMapUpdateInput,
  Prisma.SymbolMapOrderByWithRelationInput
> {
  protected readonly entityName = 'Symbol map';

  constructor(@inject(API_TOKENS.Prisma) private readonly prisma: PrismaClient) {
    super(prisma.symbolMap);
  }

  forSymbol(symbolId: string): Promise<SymbolMap[]> {
    return this.prisma.symbolMap.findMany({
      where: { symbolId },
      orderBy: { brokerServer: 'asc' },
    });
  }

  find(symbolId: string, brokerServer: string): Promise<SymbolMap | null> {
    return this.prisma.symbolMap.findUnique({
      where: { symbolId_brokerServer: { symbolId, brokerServer } },
    });
  }

  /** One row per (symbol, broker server): insert or replace. */
  upsert(
    symbolId: string,
    brokerServer: string,
    data: Omit<Prisma.SymbolMapUncheckedCreateInput, 'symbolId' | 'brokerServer'>,
  ): Promise<SymbolMap> {
    return this.prisma.symbolMap.upsert({
      where: { symbolId_brokerServer: { symbolId, brokerServer } },
      create: { ...data, symbolId, brokerServer },
      update: data,
    });
  }

  /** Deletes only when the map belongs to the symbol; returns whether it did. */
  async removeFromSymbol(symbolId: string, mapId: string): Promise<boolean> {
    const { count } = await this.prisma.symbolMap.deleteMany({ where: { id: mapId, symbolId } });
    return count > 0;
  }
}
