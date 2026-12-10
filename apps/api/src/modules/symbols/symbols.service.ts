import {
  BaseService,
  ConflictError,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  type Logger,
} from '@app/core';
import { Prisma } from '@app/database';
import type {
  SymbolCreateDto,
  SymbolDto,
  SymbolMapDto,
  SymbolMapUpsertDto,
  SymbolUpdateDto,
  SymbolWithMapsDto,
} from '@app/shared';
import { SymbolMapper } from './symbol.mapper.js';
import { SymbolMapsRepository, SymbolsRepository } from './symbols.repository.js';
import { AuditService } from '../audit/audit.service.js';

const DECIMAL_FIELDS: ReadonlySet<string> = new Set(['pipSize', 'contractSize']);

/** Lot rules and the name a broker server uses for a symbol (trading needs these). */
export interface BrokerSymbolSpec {
  symbolId: string;
  symbol: string;
  brokerSymbol: string;
  minLot: Prisma.Decimal;
  maxLot: Prisma.Decimal;
  lotStep: Prisma.Decimal;
  stopsLevelPts: number;
  /** False when no map exists and the defaults (platform name, 0.01 lots) were used. */
  mapped: boolean;
}

/**
 * The platform symbol list (FR-15) and per-broker names (symbol maps). Symbols
 * are never deleted, only deactivated, because signals and trades refer to them.
 */
@injectable()
export class SymbolsService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly symbols: SymbolsRepository,
    private readonly maps: SymbolMapsRepository,
    private readonly audit: AuditService,
  ) {
    super(logger);
  }

  async listActive(): Promise<SymbolDto[]> {
    return (await this.symbols.list(false)).map((s) => SymbolMapper.toDto(s));
  }

  async listAll(): Promise<SymbolWithMapsDto[]> {
    return (await this.symbols.listWithMaps()).map((s) => ({
      ...SymbolMapper.toDto(s),
      maps: s.maps.map((m) => SymbolMapper.mapToDto(m)),
    }));
  }

  async create(dto: SymbolCreateDto, actorId: string): Promise<SymbolDto> {
    if ((await this.symbols.findByName(dto.name)) !== null) {
      throw new ConflictError(`Symbol ${dto.name} already exists`);
    }
    const symbol = await this.symbols.create({
      ...dto,
      description: dto.description ?? null,
      pipSize: new Prisma.Decimal(dto.pipSize),
      contractSize: new Prisma.Decimal(dto.contractSize),
    });
    this.logger.info({ actorId, symbolId: symbol.id, name: symbol.name }, 'symbol created');
    await this.audit.record({
      actorId: actorId,
      action: 'SYMBOL_CREATE',
      entity: 'Symbol',
      entityId: symbol.id,
      meta: { name: symbol.name },
    });
    return SymbolMapper.toDto(symbol);
  }

  async update(id: string, dto: SymbolUpdateDto, actorId: string): Promise<SymbolDto> {
    await this.symbols.findByIdOrThrow(id);
    const data: Prisma.SymbolUpdateInput = {};
    for (const [key, value] of Object.entries(dto)) {
      if (value === undefined) continue;
      Object.assign(data, {
        [key]: DECIMAL_FIELDS.has(key) ? new Prisma.Decimal(String(value)) : value,
      });
    }
    const symbol = await this.symbols.update(id, data);
    this.logger.info({ actorId, symbolId: id, changed: Object.keys(dto) }, 'symbol updated');
    await this.audit.record({
      actorId: actorId,
      action: 'SYMBOL_UPDATE',
      entity: 'Symbol',
      entityId: id,
      meta: { changed: Object.keys(data) },
    });
    return SymbolMapper.toDto(symbol);
  }

  /** Hides the symbol from new selections; history keeps pointing at it. */
  async deactivate(id: string, actorId: string): Promise<SymbolDto> {
    await this.symbols.findByIdOrThrow(id);
    const symbol = await this.symbols.update(id, { isActive: false });
    this.logger.info({ actorId, symbolId: id }, 'symbol deactivated');
    await this.audit.record({
      actorId: actorId,
      action: 'SYMBOL_HIDE',
      entity: 'Symbol',
      entityId: id,
      meta: { name: symbol.name },
    });
    return SymbolMapper.toDto(symbol);
  }

  async mapsOf(symbolId: string): Promise<SymbolMapDto[]> {
    await this.symbols.findByIdOrThrow(symbolId);
    return (await this.maps.forSymbol(symbolId)).map((m) => SymbolMapper.mapToDto(m));
  }

  async upsertMap(
    symbolId: string,
    dto: SymbolMapUpsertDto,
    actorId: string,
  ): Promise<SymbolMapDto> {
    await this.symbols.findByIdOrThrow(symbolId);
    const map = await this.maps.upsert(symbolId, dto.brokerServer, {
      brokerSymbol: dto.brokerSymbol,
      minLot: new Prisma.Decimal(dto.minLot),
      maxLot: new Prisma.Decimal(dto.maxLot),
      lotStep: new Prisma.Decimal(dto.lotStep),
      stopsLevelPts: dto.stopsLevelPts,
    });
    this.logger.info(
      { actorId, symbolId, brokerServer: dto.brokerServer, brokerSymbol: dto.brokerSymbol },
      'symbol map saved',
    );
    await this.audit.record({
      actorId: actorId,
      action: 'SYMBOL_MAP_SAVE',
      entity: 'Symbol',
      entityId: symbolId,
      meta: { brokerServer: dto.brokerServer, brokerSymbol: dto.brokerSymbol },
    });
    return SymbolMapper.mapToDto(map);
  }

  async removeMap(symbolId: string, mapId: string, actorId: string): Promise<void> {
    if (!(await this.maps.removeFromSymbol(symbolId, mapId))) {
      throw new NotFoundError('Symbol map', mapId);
    }
    this.logger.info({ actorId, symbolId, mapId }, 'symbol map removed');
    await this.audit.record({
      actorId: actorId,
      action: 'SYMBOL_MAP_REMOVE',
      entity: 'Symbol',
      entityId: symbolId,
      meta: { mapId },
    });
  }

  /**
   * What to send to a given broker server for a symbol. Without a map the
   * platform name and default lot rules are used (most brokers match).
   */
  async specFor(symbolId: string, brokerServer: string): Promise<BrokerSymbolSpec> {
    const symbol = await this.symbols.findByIdOrThrow(symbolId);
    const map = await this.maps.find(symbolId, brokerServer);
    if (map === null) {
      return {
        symbolId,
        symbol: symbol.name,
        brokerSymbol: symbol.name,
        minLot: new Prisma.Decimal('0.01'),
        maxLot: new Prisma.Decimal('100'),
        lotStep: new Prisma.Decimal('0.01'),
        stopsLevelPts: 0,
        mapped: false,
      };
    }
    return {
      symbolId,
      symbol: symbol.name,
      brokerSymbol: map.brokerSymbol,
      minLot: map.minLot,
      maxLot: map.maxLot,
      lotStep: map.lotStep,
      stopsLevelPts: map.stopsLevelPts,
      mapped: true,
    };
  }
}
