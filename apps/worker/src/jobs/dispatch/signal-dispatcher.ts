import type { IClock, ILivePublisher, Logger } from '@app/core';
import type { NotificationEvent, NotifyResult } from '@app/notifications';
import { LIVE_EVENTS, type SignalStatus, type TradingStyle } from '@app/shared';
import type { SignalToDispatch } from './dispatch.repository.js';
import { SignalAlert } from './signal-alert.js';

export interface IDispatchStore {
  findToDispatch(id: string): Promise<SignalToDispatch | null>;
}

export interface IEntitledUsers {
  entitledUsers(symbolId: string, style: TradingStyle): Promise<string[]>;
}

export interface INotify {
  notify(event: NotificationEvent): Promise<NotifyResult>;
}

/** Queues auto-trade executions for the users' auto-trading accounts (F-037). */
export interface IAutoTradeScheduler {
  schedule(signalId: string, userIds: readonly string[]): Promise<number>;
}

export type DispatchOutcome =
  | { status: 'dispatched'; users: number; alerted: number; executions: number }
  | { status: 'skipped'; reason: 'not_found' | 'closed' | 'expired' };

/** Statuses a signal can still be acted on in; later ones are not worth an alert. */
const OPEN: readonly SignalStatus[] = ['PENDING', 'TRIGGERED'];

/**
 * Fans a new signal out (F-032): only users whose plan covers the pair and the
 * style get it (`EntitlementService.entitledUsers`). Their auto-trading
 * accounts get an execution job first (F-037). Each user gets an alert through
 * `Notifier` (in-app + Telegram/push per preferences; recorded once per
 * signal, so a retried job does not alert twice) and one live WebSocket event.
 */
export class SignalDispatcher {
  constructor(
    private readonly logger: Logger,
    private readonly clock: IClock,
    private readonly store: IDispatchStore,
    private readonly entitlements: IEntitledUsers,
    private readonly notifier: INotify,
    private readonly live: ILivePublisher,
    private readonly webBaseUrl: string,
    private readonly autoTrades: IAutoTradeScheduler | null = null,
  ) {}

  async dispatch(signalId: string): Promise<DispatchOutcome> {
    const signal = await this.store.findToDispatch(signalId);
    if (!signal) return { status: 'skipped', reason: 'not_found' };
    if (!OPEN.includes(signal.status)) return { status: 'skipped', reason: 'closed' };
    if (signal.expiresAt.getTime() <= this.clock.now().getTime()) {
      return { status: 'skipped', reason: 'expired' };
    }

    const users = await this.entitlements.entitledUsers(signal.symbolId, signal.style);
    // Orders first: execution is the most time-sensitive part (NFR-2).
    const executions = await this.scheduleAutoTrades(signal.id, users);
    const dto = SignalAlert.dto(signal);
    const url = `${this.webBaseUrl.replace(/\/+$/, '')}/signals/${signal.id}`;
    let alerted = 0;
    for (const userId of users) {
      const result = await this.notifier.notify({
        userId,
        type: 'SIGNAL_NEW',
        title: SignalAlert.title(dto),
        body: SignalAlert.body(dto),
        url,
        signalId: signal.id,
      });
      if (result.created) alerted++;
    }
    if (users.length > 0) {
      try {
        await this.live.publish({
          event: LIVE_EVENTS.SIGNAL_CREATED,
          userIds: users,
          payload: dto,
        });
      } catch (error) {
        // Alerts are stored; the dashboard also loads signals on its own.
        this.logger.error({ err: error, signalId }, 'live signal event not published');
      }
    }
    this.logger.info({ signalId, users: users.length, alerted, executions }, 'signal dispatched');
    return { status: 'dispatched', users: users.length, alerted, executions };
  }

  private async scheduleAutoTrades(signalId: string, users: readonly string[]): Promise<number> {
    if (this.autoTrades === null || users.length === 0) return 0;
    try {
      return await this.autoTrades.schedule(signalId, users);
    } catch (error) {
      // Fail the job so it retries: execution job ids and stored alerts make a rerun safe.
      this.logger.error({ err: error, signalId }, 'auto trades not queued');
      throw error;
    }
  }
}
