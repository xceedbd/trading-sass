import type { IClock, Logger } from '@app/core';
import { z } from 'zod';
import type { TradingRepository } from './trading.repository.js';

export const KILL_SWITCH_KEY = 'AUTO_TRADING_KILL_SWITCH';

/** The seed stores a bare boolean; once set from admin it holds an object with who/why/when. */
const stateSchema = z.union([
  z.boolean().transform((halted) => ({ halted, reason: null, at: null })),
  z.object({
    halted: z.boolean(),
    reason: z.string().nullable().default(null),
    at: z.string().nullable().default(null),
  }),
]);

export interface KillSwitchState {
  /** True: no auto trade is placed for anyone (FR-28). */
  halted: boolean;
  reason: string | null;
  at: string | null;
  by: string | null;
}

/**
 * Global stop for auto trading, stored in `app_settings`. A malformed value
 * counts as **halted**: when unsure, don't trade.
 */
export class KillSwitch {
  constructor(
    private readonly logger: Logger,
    private readonly clock: IClock,
    private readonly repo: TradingRepository,
  ) {}

  async state(): Promise<KillSwitchState> {
    const row = await this.repo.setting(KILL_SWITCH_KEY);
    if (row === null) return { halted: false, reason: null, at: null, by: null };
    const parsed = stateSchema.safeParse(row.value);
    if (!parsed.success) {
      this.logger.error({ key: KILL_SWITCH_KEY }, 'invalid kill switch value: treating as halted');
      return { halted: true, reason: 'Invalid kill switch setting', at: null, by: null };
    }
    const by =
      typeof row.value === 'object' && row.value !== null && 'by' in row.value
        ? row.value.by
        : null;
    return { ...parsed.data, by: typeof by === 'string' ? by : null };
  }

  async set(halted: boolean, reason: string | null, by: string): Promise<KillSwitchState> {
    const state = { halted, reason, at: this.clock.now().toISOString(), by };
    await this.repo.saveSetting(KILL_SWITCH_KEY, state, by);
    this.logger.warn({ halted, reason, by }, 'auto trading kill switch changed');
    return state;
  }
}
