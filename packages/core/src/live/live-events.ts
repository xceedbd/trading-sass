import { z } from 'zod';

/** Redis pub/sub channel from the worker to every API instance's WebSocket server. */
export const LIVE_EVENTS_CHANNEL = 'live:events';

/**
 * One message on the live channel: the API emits `event` with `payload` to
 * each listed user's sockets. The worker decides who may receive it.
 */
export const liveMessageSchema = z.object({
  event: z.string().min(1).max(64),
  userIds: z.array(z.string().min(1).max(64)).max(100_000),
  payload: z.unknown(),
});
export type LiveMessage = z.output<typeof liveMessageSchema>;

/** Sends live events to signed-in users (worker side). */
export interface ILivePublisher {
  publish(message: LiveMessage): Promise<void>;
}
