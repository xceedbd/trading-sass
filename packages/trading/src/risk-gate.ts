import type { RiskSettingsDto, TradingStyle } from '@app/shared';
import type { DailyLossGuard } from './daily-loss-guard.js';
import type { KillSwitch } from './kill-switch.js';

export type RiskBlock =
  | 'KILL_SWITCH'
  | 'STYLE_NOT_AUTO_TRADED'
  | 'DAILY_LOSS_HALT'
  | 'MAX_OPEN_TRADES'
  | 'SPREAD_TOO_WIDE';

export interface AutoTradeCheck {
  userId: string;
  style: TradingStyle;
  balance: string;
  openTrades: number;
  /** Current spread in points, when known. */
  spreadPoints?: number;
  settings: RiskSettingsDto;
}

/**
 * Everything that must allow an automatic trade before sizing it
 * (ARCHITECTURE §C step 2): kill switch, the style is opted in, the daily
 * loss limit, max open trades and max spread. Returns every block found.
 */
export class RiskGate {
  constructor(
    private readonly killSwitch: KillSwitch,
    private readonly dailyLoss: DailyLossGuard,
  ) {}

  async check(input: AutoTradeCheck): Promise<RiskBlock[]> {
    const blocks: RiskBlock[] = [];
    if ((await this.killSwitch.state()).halted) blocks.push('KILL_SWITCH');
    if (!input.settings.autoTradeStyles.includes(input.style)) blocks.push('STYLE_NOT_AUTO_TRADED');
    const today = await this.dailyLoss.today(
      input.userId,
      input.balance,
      input.settings.dailyLossLimitPct,
    );
    if (today.halted) blocks.push('DAILY_LOSS_HALT');
    if (input.openTrades >= input.settings.maxOpenTrades) blocks.push('MAX_OPEN_TRADES');
    const maxSpread = input.settings.maxSpreadPoints;
    if (
      maxSpread !== null &&
      maxSpread !== undefined &&
      input.spreadPoints !== undefined &&
      input.spreadPoints > maxSpread
    ) {
      blocks.push('SPREAD_TOO_WIDE');
    }
    return blocks;
  }
}
