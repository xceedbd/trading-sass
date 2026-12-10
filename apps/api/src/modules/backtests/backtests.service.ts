import {
  BACKTEST_RUN_JOB,
  BaseService,
  backtestJobId,
  inject,
  injectable,
  NotFoundError,
  QUEUE_NAMES,
  TOKENS,
  ValidationError,
  type IJobQueue,
  type Logger,
  type Paginated,
} from '@app/core';
import type {
  BacktestCreateDto,
  BacktestListQuery,
  BacktestRunDto,
  BacktestTradeDto,
} from '@app/shared';
import { BacktestMapper } from './backtest.mapper.js';
import { BacktestsRepository } from './backtests.repository.js';
import { AuditService } from '../audit/audit.service.js';

/**
 * Admin backtest runs (F-027b): stores the request as a QUEUED run and puts
 * one job (id `backtest:<runId>`) on the backtest queue; the worker runs it
 * with the same engine code as live analysis and stores metrics + trades.
 */
@injectable()
export class BacktestsService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.JobQueue) private readonly queue: IJobQueue,
    private readonly runs: BacktestsRepository,
    private readonly audit: AuditService,
  ) {
    super(logger);
  }

  async create(dto: BacktestCreateDto, userId: string): Promise<BacktestRunDto> {
    const config =
      dto.engineConfigId === undefined
        ? await this.runs.activeEngineConfig(dto.style)
        : await this.runs.engineConfig(dto.engineConfigId);
    if (!config) throw new NotFoundError('Engine config', dto.engineConfigId);
    if (config.style !== dto.style) {
      throw new ValidationError(
        `Engine config ${config.id} is for ${config.style}, not ${dto.style}`,
      );
    }
    const symbolIds = [...new Set(dto.symbolIds)];
    if ((await this.runs.countSymbols(symbolIds)) !== symbolIds.length) {
      throw new ValidationError('Unknown symbol in symbolIds');
    }
    const run = await this.runs.create({
      engineConfigId: config.id,
      style: dto.style,
      symbols: symbolIds,
      fromDate: dto.from,
      toDate: dto.to,
      options: {
        spreadPoints: dto.spreadPoints,
        commissionPoints: dto.commissionPoints,
        lookbackBars: dto.lookbackBars,
      },
      createdBy: userId,
    });
    await this.queue.enqueue({
      queue: QUEUE_NAMES.BACKTEST,
      name: BACKTEST_RUN_JOB,
      data: { runId: run.id },
      jobId: backtestJobId(run.id),
    });
    this.logger.info({ runId: run.id, style: dto.style, userId }, 'backtest queued');
    await this.audit.record({
      actorId: userId,
      action: 'BACKTEST_START',
      entity: 'BacktestRun',
      entityId: run.id,
      meta: { style: dto.style, engineConfigId: config.id, symbols: symbolIds.length },
    });
    return this.get(run.id);
  }

  async list(query: BacktestListQuery): Promise<Paginated<BacktestRunDto>> {
    const { items, total } = await this.runs.page(query.style, query.page, query.pageSize);
    return {
      items: items.map((r) => BacktestMapper.run(r)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(id: string): Promise<BacktestRunDto> {
    const run = await this.runs.findWithConfig(id);
    if (!run) throw new NotFoundError('Backtest run', id);
    return BacktestMapper.run(run);
  }

  async trades(id: string): Promise<BacktestTradeDto[]> {
    await this.get(id);
    return (await this.runs.trades(id)).map((t) => BacktestMapper.trade(t));
  }
}
