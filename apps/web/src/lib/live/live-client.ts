import { LIVE_EVENTS, type SignalAlertDto } from '@app/shared';
import { io, type Socket } from 'socket.io-client';

/** Must match the API's `LIVE_PATH`. */
export const LIVE_PATH = '/api/v1/live';

export interface LiveClientOptions {
  /** REST base URL (`…/api/v1`); the socket connects to its origin. */
  apiUrl: string;
  getAccessToken: () => string | null;
  /** Gets a new access token after the server refused the current one. */
  refreshSession: () => Promise<boolean>;
  /** Test seam. */
  connect?: typeof io;
}

type SignalHandler = (signal: SignalAlertDto) => void;

/**
 * One Socket.IO connection per tab for live events (F-032/F-033). It sends
 * the in-memory access token on every (re)connect and refreshes it once when
 * the server refuses it.
 */
export class LiveClient {
  private socket: Socket | null = null;
  private readonly handlers = new Set<SignalHandler>();
  private retriedAuth = false;

  constructor(private readonly options: LiveClientOptions) {}

  static origin(apiUrl: string): string {
    return new URL(apiUrl).origin;
  }

  /** Subscribes to new signals; connects on the first subscriber, disconnects after the last. */
  onSignal(handler: SignalHandler): () => void {
    this.handlers.add(handler);
    this.ensureConnected();
    return () => {
      this.handlers.delete(handler);
      if (this.handlers.size === 0) this.disconnect();
    };
  }

  get connected(): boolean {
    return this.socket?.connected === true;
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
  }

  private ensureConnected(): void {
    if (this.socket !== null) return;
    const connect = this.options.connect ?? io;
    const socket = connect(LiveClient.origin(this.options.apiUrl), {
      path: LIVE_PATH,
      transports: ['websocket'],
      withCredentials: true,
      auth: (cb) => {
        cb({ token: this.options.getAccessToken() ?? '' });
      },
    });
    socket.on('connect', () => {
      this.retriedAuth = false;
    });
    socket.on('connect_error', () => {
      if (socket.active || this.retriedAuth) return;
      // The server refused the token (expired): refresh once, then reconnect.
      this.retriedAuth = true;
      void this.options.refreshSession().then((ok) => {
        if (ok && this.socket === socket) socket.connect();
      });
    });
    socket.on(LIVE_EVENTS.SIGNAL_CREATED, (signal: SignalAlertDto) => {
      for (const handler of this.handlers) handler(signal);
    });
    this.socket = socket;
  }
}
