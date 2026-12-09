import { Prisma, type RiskSettings } from '@app/database';
import { TRADING_STYLES, type RiskSettingsDto, type TradingStyle } from '@app/shared';
import type { TradingRepository } from './trading.repository.js';

/** Used until the customer saves their own (same as the DB defaults; no auto-trade styles). */
export const DEFAULT_RISK_SETTINGS: RiskSettingsDto = {
  riskPercent: '1.00',
  dailyLossLimitPct: '3.00',
  maxOpenTrades: 3,
  autoTradeStyles: [],
  maxSpreadPoints: null,
};

/**
 * The customer's risk settings (FR-25). Trade management (50% at 1:2, SL to
 * entry) is the owner's rule and not editable here.
 */
export class RiskSettingsService {
  constructor(private readonly repo: TradingRepository) {}

  async get(userId: string): Promise<RiskSettingsDto> {
    const row = await this.repo.riskSettings(userId);
    return row === null ? { ...DEFAULT_RISK_SETTINGS } : RiskSettingsService.dto(row);
  }

  async save(userId: string, dto: RiskSettingsDto): Promise<RiskSettingsDto> {
    const row = await this.repo.saveRiskSettings(userId, {
      riskPercent: dto.riskPercent,
      dailyLossLimitPct: dto.dailyLossLimitPct,
      maxOpenTrades: dto.maxOpenTrades,
      autoTradeStyles: [...new Set(dto.autoTradeStyles)],
      maxSpreadPoints: dto.maxSpreadPoints ?? null,
    });
    return RiskSettingsService.dto(row);
  }

  static dto(row: RiskSettings): RiskSettingsDto {
    const styles = Array.isArray(row.autoTradeStyles)
      ? row.autoTradeStyles.filter((s): s is TradingStyle =>
          (TRADING_STYLES as readonly unknown[]).includes(s),
        )
      : [];
    return {
      riskPercent: new Prisma.Decimal(row.riskPercent).toFixed(2),
      dailyLossLimitPct: new Prisma.Decimal(row.dailyLossLimitPct).toFixed(2),
      maxOpenTrades: row.maxOpenTrades,
      autoTradeStyles: styles,
      maxSpreadPoints: row.maxSpreadPoints,
    };
  }
}
