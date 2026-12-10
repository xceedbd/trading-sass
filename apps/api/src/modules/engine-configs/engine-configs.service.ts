import { EngineConfig, EngineError, type EngineParams } from '@app/analysis-engine';
import {
  BaseService,
  ConflictError,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  ValidationError,
  type Logger,
} from '@app/core';
import { Prisma, type TradingStyle } from '@app/database';
import type { EngineConfigCreateDto, EngineConfigDto } from '@app/shared';
import type { ClientMeta } from '../../http/client-meta.js';
import { EngineConfigMapper } from './engine-config.mapper.js';
import { EngineConfigsRepository } from './engine-configs.repository.js';

const CREATE_ATTEMPTS = 3;
const SECTIONS: readonly string[] = ['structure', 'zone', 'liquidity', 'range', 'signal'];

/**
 * Admin editor for the analysis engine's parameters (F-041). Each save is a
 * new immutable version, checked by the engine itself (same parser as live
 * analysis and backtests), stored fully resolved so a later change of a
 * default never changes what an old version meant. Activation switches the
 * style's live config.
 */
@injectable()
export class EngineConfigsService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    private readonly configs: EngineConfigsRepository,
  ) {
    super(logger);
  }

  async list(style: TradingStyle | undefined): Promise<EngineConfigDto[]> {
    return (await this.configs.list(style)).map((r) => EngineConfigMapper.toDto(r));
  }

  async get(id: string): Promise<EngineConfigDto> {
    const row = await this.configs.one(id);
    if (row === null) throw new NotFoundError('Engine config', id);
    return EngineConfigMapper.toDto(row);
  }

  /** The engine's built-in defaults for a style: a starting point for a new version. */
  defaults(style: TradingStyle): EngineParams {
    return EngineConfig.defaults(style).toParams();
  }

  async create(
    dto: EngineConfigCreateDto,
    actorId: string,
    meta: ClientMeta,
  ): Promise<EngineConfigDto> {
    const params = this.resolve(dto.style, dto.params);
    for (let attempt = 1; ; attempt++) {
      try {
        const row = await this.configs.createVersion(
          {
            style: dto.style,
            params: params as unknown as Prisma.InputJsonValue,
            notes: dto.notes === undefined || dto.notes === '' ? null : dto.notes,
          },
          { actorId, ip: meta.ip },
        );
        this.logger.info(
          { actorId, style: row.style, version: row.version },
          'engine config version saved',
        );
        return await this.get(row.id);
      } catch (err) {
        // Two saves of the same style at once: the loser takes the next number.
        const clash = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
        if (!clash || attempt >= CREATE_ATTEMPTS) {
          if (clash) throw new ConflictError('Another version was saved at the same time; retry');
          throw err;
        }
      }
    }
  }

  async activate(id: string, actorId: string, meta: ClientMeta): Promise<EngineConfigDto> {
    const row = await this.configs.one(id);
    if (row === null) throw new NotFoundError('Engine config', id);
    // Re-check: a version saved before a stricter rule must not go live unchecked.
    this.resolve(row.style, row.params);
    if (!row.isActive) {
      await this.configs.activate(row, { actorId, ip: meta.ip });
      this.logger.warn(
        { actorId, style: row.style, version: row.version },
        'engine config activated',
      );
    }
    return this.get(id);
  }

  private resolve(style: TradingStyle, params: unknown): EngineParams {
    if (typeof params === 'object' && params !== null) {
      const unknown = Object.keys(params).filter((k) => !SECTIONS.includes(k));
      if (unknown.length > 0) {
        throw new ValidationError(
          `Unknown parameter group: ${unknown.join(', ')} (use ${SECTIONS.join(', ')})`,
        );
      }
    }
    try {
      return EngineConfig.parse({ style, params }).toParams();
    } catch (err) {
      if (err instanceof EngineError) throw new ValidationError(err.message);
      throw err;
    }
  }
}
