import type { AppError } from '@app/core';
import {
  BrokerAuthError,
  BrokerNotReadyError,
  BrokerServerNotFoundError,
} from '../broker.errors.js';
import { errorBodySchema } from './metaapi.schemas.js';

/** Turns MetaApi 4xx error bodies into domain errors the customer can act on. */
export class MetaApiErrorMapper {
  static map(status: number, body: unknown): AppError | undefined {
    if (status !== 400) return undefined;
    const parsed = errorBodySchema.safeParse(body);
    if (!parsed.success) return undefined;
    const details = parsed.data.details;
    const code =
      typeof details === 'string'
        ? details
        : typeof details === 'object' && details !== null && 'code' in details
          ? String(details.code)
          : undefined;

    switch (code) {
      case 'E_AUTH':
        return new BrokerAuthError();
      case 'E_SRV_NOT_FOUND':
        return new BrokerServerNotFoundError(MetaApiErrorMapper.suggestions(details));
      case 'E_SERVER_TIMEZONE':
        return new BrokerNotReadyError(
          'We could not read the broker settings yet. Please try again in a few minutes.',
        );
      default:
        return undefined;
    }
  }

  /** `details.serversByBrokers` is `{ [broker]: string[] }`; flatten to a short list. */
  private static suggestions(details: unknown): string[] {
    if (typeof details !== 'object' || details === null || !('serversByBrokers' in details)) {
      return [];
    }
    const byBroker = details.serversByBrokers;
    if (typeof byBroker !== 'object' || byBroker === null) return [];
    return Object.values(byBroker)
      .flatMap((servers: unknown): unknown[] =>
        Array.isArray(servers) ? (servers as unknown[]) : [],
      )
      .filter((s): s is string => typeof s === 'string')
      .slice(0, 10);
  }
}
