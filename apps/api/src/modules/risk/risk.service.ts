import { BaseService, inject, injectable, TOKENS, type IClock, type Logger } from '@app/core';
import type { PrismaClient } from '@app/database';
import type {
  KillSwitchDto,
  KillSwitchUpdateDto,
  RiskOverviewDto,
  RiskSettingsDto,
} from '@app/shared';
import {
  DailyLossGuard,
  KILL_SWITCH_KEY,
  KillSwitch,
  RiskSettingsService,
  TradingRepository,
} from '@app/trading';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { ApiConfig } from '../../config/api-env.js';
import { AuditService } from '../audit/audit.service.js';

/** Customer risk settings + today's loss state, and the admin kill switch (F-035). */
@injectable()
export class RiskService extends BaseService {
  private readonly settings: RiskSettingsService;
  private readonly dailyLoss: DailyLossGuard;
  private readonly killSwitch: KillSwitch;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(API_TOKENS.Prisma) prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {
    super(logger);
    const repo = new TradingRepository(prisma);
    this.settings = new RiskSettingsService(repo);
    this.dailyLoss = new DailyLossGuard(repo, clock, config.get('FEED_SERVER_OFFSET_MINUTES'));
    this.killSwitch = new KillSwitch(this.logger, clock, repo);
  }

  async overview(userId: string): Promise<RiskOverviewDto> {
    const settings = await this.settings.get(userId);
    const [today, kill] = await Promise.all([
      this.dailyLoss.peek(userId, settings.dailyLossLimitPct),
      this.killSwitch.state(),
    ]);
    return { settings, today, autoTradingPaused: kill.halted };
  }

  async saveSettings(userId: string, dto: RiskSettingsDto): Promise<RiskOverviewDto> {
    await this.settings.save(userId, dto);
    const overview = await this.overview(userId);
    await this.audit.record({
      actorId: userId,
      action: 'RISK_SETTINGS_UPDATE',
      entity: 'RiskSettings',
      entityId: userId,
      meta: { ...overview.settings },
    });
    return overview;
  }

  killSwitchState(): Promise<KillSwitchDto> {
    return this.killSwitch.state();
  }

  async setKillSwitch(adminId: string, dto: KillSwitchUpdateDto): Promise<KillSwitchDto> {
    const state = await this.killSwitch.set(dto.halted, dto.reason ?? null, adminId);
    await this.audit.record({
      actorId: adminId,
      action: dto.halted ? 'KILL_SWITCH_ON' : 'KILL_SWITCH_OFF',
      entity: 'AppSetting',
      entityId: KILL_SWITCH_KEY,
      meta: { reason: dto.reason ?? null },
    });
    return state;
  }
}
