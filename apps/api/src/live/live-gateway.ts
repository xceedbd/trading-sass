import type { LiveMessage, Logger } from '@app/core';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';

/** Socket.IO path, next to the REST API. */
export const LIVE_PATH = '/api/v1/live';

export interface ILiveTokenVerifier {
  verify(token: string): Promise<{ userId: string }>;
}

interface SocketData {
  userId: string;
}

const userRoom = (userId: string): string => `user:${userId}`;

/**
 * WebSocket endpoint for live events (F-032). A client connects with
 * `auth: { token: <access token> }` and joins its own `user:<id>` room; the
 * gateway never decides who gets what: the worker lists the user ids.
 * The token is checked at connect time; clients reconnect with a fresh one.
 */
export class LiveGateway {
  private io: Server | null = null;

  constructor(
    private readonly logger: Logger,
    private readonly tokens: ILiveTokenVerifier,
    private readonly corsOrigins: string[],
  ) {}

  attach(server: HttpServer): void {
    const io = new Server(server, {
      path: LIVE_PATH,
      serveClient: false,
      cors: { origin: this.corsOrigins, credentials: true },
    });
    io.use((socket, next) => {
      const auth: unknown = socket.handshake.auth;
      const token =
        typeof auth === 'object' && auth !== null && 'token' in auth ? auth.token : undefined;
      if (typeof token !== 'string' || token === '') {
        next(new Error('Sign in required'));
        return;
      }
      this.tokens.verify(token).then(
        (context) => {
          socket.data = { userId: context.userId } satisfies SocketData;
          next();
        },
        () => {
          next(new Error('Invalid access token'));
        },
      );
    });
    io.on('connection', (socket: Socket) => {
      const { userId } = socket.data as SocketData;
      void socket.join(userRoom(userId));
    });
    this.io = io;
  }

  /** Emits to every socket of the listed users (all API instances get the same message). */
  deliver(message: LiveMessage): void {
    if (this.io === null || message.userIds.length === 0) return;
    this.io.to(message.userIds.map(userRoom)).emit(message.event, message.payload);
    this.logger.debug({ event: message.event, users: message.userIds.length }, 'live event');
  }

  async close(): Promise<void> {
    await this.io?.close();
    this.io = null;
  }
}
