import { EntitlementService, UserSymbolRepository } from '@app/billing';
import {
  BaseService,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  type IClock,
  type Logger,
  type Paginated,
} from '@app/core';
import { Prisma, type PrismaClient } from '@app/database';
import {
  TIMEFRAME_MINUTES,
  type SignalAlertDto,
  type SignalCandleDto,
  type SignalDetailDto,
  type SignalListQuery,
  type SignalStatsDto,
  type SignalStatus,
} from '@app/shared';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { AuthContext } from '../auth/index.js';
import { SignalMapper } from './signal.mapper.js';
import {
  SignalsRepository,
  type SignalScope,
  type SignalWithSymbol,
} from './signals.repository.js';

/** Bars shown before the signal and after it closed. */
const BARS_BEFORE = 150;
const BARS_AFTER = 30;

const OPEN: readonly SignalStatus[] = ['PENDING', 'TRIGGERED', 'TP1_HIT'];

/**
 * Signals a customer may see (F-033): those on the pairs and styles their
 * plan covers now (`EntitlementService`); admins see all. A signal outside
 * the caller's scope answers 404, so ids don't leak.
 */
@injectable()
export class SignalsService extends BaseService {
  private readonly entitlements: EntitlementService;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(API_TOKENS.Prisma) prisma: PrismaClient,
    private readonly repo: SignalsRepository,
  ) {
    super(logger);
    this.entitlements = new EntitlementService(new UserSymbolRepository(prisma));
  }

  async scope(caller: AuthContext): Promise<SignalScope> {
    if (caller.role === 'ADMIN') return 'ALL';
    const entitlement = await this.entitlements.forUser(caller.userId);
    return entitlement.symbols
      .filter((s) => s.entitled)
      .map((s) => ({ symbolId: s.symbolId, styles: [...s.activeStyles] }));
  }

  async list(caller: AuthContext, query: SignalListQuery): Promise<Paginated<SignalAlertDto>> {
    const where = SignalsRepository.where(await this.scope(caller), query);
    const { items, total } =
      where === null
        ? { items: [], total: 0 }
        : await this.repo.page(where, query.page, query.pageSize);
    return {
      items: items.map((s) => SignalMapper.alert(s)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(caller: AuthContext, id: string): Promise<SignalDetailDto> {
    return SignalMapper.detail(await this.visible(caller, id));
  }

  async candles(caller: AuthContext, id: string): Promise<SignalCandleDto[]> {
    const signal = await this.visible(caller, id);
    const timeframe = SignalMapper.chartTimeframe(signal);
    const barMs = TIMEFRAME_MINUTES[timeframe] * 60_000;
    const now = this.clock.now().getTime();
    const from = new Date(signal.createdAt.getTime() - BARS_BEFORE * barMs);
    const end = signal.closedAt ? signal.closedAt.getTime() + BARS_AFTER * barMs : now;
    const rows = await this.repo.candles(
      signal.symbolId,
      timeframe,
      from,
      new Date(Math.min(end, now)),
    );
    return rows.map((c) => SignalMapper.candle(c, signal.symbol.digits));
  }

  async stats(caller: AuthContext): Promise<SignalStatsDto> {
    const where = SignalsRepository.where(await this.scope(caller));
    const groups = where === null ? [] : await this.repo.stats(where);
    const count = (statuses: readonly SignalStatus[]) =>
      groups.filter((g) => statuses.includes(g.status)).reduce((n, g) => n + g._count._all, 0);
    const total = count(groups.map((g) => g.status));
    const open = count(OPEN);
    const wins = count(['TP_HIT']);
    const losses = count(['SL_HIT']);
    const breakeven = count(['BREAKEVEN']);
    const sumR = groups.reduce((sum, g) => sum.plus(g._sum.resultR ?? 0), new Prisma.Decimal(0));
    const scored = wins + losses + breakeven;
    return {
      total,
      open,
      closed: total - open,
      wins,
      losses,
      breakeven,
      winRate:
        wins + losses === 0
          ? null
          : new Prisma.Decimal(wins)
              .div(wins + losses)
              .times(100)
              .toFixed(1),
      totalR: sumR.toFixed(2),
      averageR: scored === 0 ? null : sumR.div(scored).toFixed(2),
    };
  }

  /** The signal row if the caller may see it, else 404 (used by trades too). */
  async visible(caller: AuthContext, id: string): Promise<SignalWithSymbol> {
    const signal = await this.repo.findWithSymbol(id);
    const scope = await this.scope(caller);
    const allowed =
      signal !== null &&
      (scope === 'ALL' ||
        scope.some((p) => p.symbolId === signal.symbolId && p.styles.includes(signal.style)));
    if (!allowed) throw new NotFoundError('Signal');
    return signal;
  }
}
