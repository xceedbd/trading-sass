import { LIVE_EVENTS_CHANNEL, LoggerFactory, type LiveMessage } from '@app/core';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIVE_PATH, LiveGateway } from '../live-gateway.js';
import { RedisLiveSubscriber, type ILiveSubscription } from '../redis-live-subscriber.js';

const logger = LoggerFactory.silent();

/** Accepts `token-<userId>` only. */
const tokens = {
  verify: (token: string) =>
    token.startsWith('token-')
      ? Promise.resolve({ userId: token.slice('token-'.length) })
      : Promise.reject(new Error('bad')),
};

describe('LiveGateway', () => {
  let server: Server;
  let gateway: LiveGateway;
  let url: string;
  const sockets: Socket[] = [];

  const client = (token: string | undefined): Socket => {
    const socket = connect(url, {
      path: LIVE_PATH,
      transports: ['websocket'],
      reconnection: false,
      ...(token === undefined ? {} : { auth: { token } }),
    });
    sockets.push(socket);
    return socket;
  };
  const connected = (socket: Socket) =>
    new Promise<void>((resolve, reject) => {
      socket.once('connect', () => {
        resolve();
      });
      socket.once('connect_error', reject);
    });

  beforeEach(async () => {
    server = createServer();
    gateway = new LiveGateway(logger, tokens, ['http://localhost:3000']);
    gateway.attach(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.disconnect();
    await gateway.close();
  });

  it('refuses sockets without a valid access token', async () => {
    await expect(connected(client(undefined))).rejects.toThrow('Sign in required');
    await expect(connected(client('nope'))).rejects.toThrow('Invalid access token');
  });

  it('delivers an event only to the listed users, on every socket they have', async () => {
    const aliceTab1 = client('token-alice');
    const aliceTab2 = client('token-alice');
    const bob = client('token-bob');
    await Promise.all([connected(aliceTab1), connected(aliceTab2), connected(bob)]);

    const received: string[] = [];
    const listen = (socket: Socket, name: string) =>
      new Promise<void>((resolve) => {
        socket.on('signal.created', (payload: { id: string }) => {
          received.push(`${name}:${payload.id}`);
          resolve();
        });
      });
    bob.on('signal.created', () => received.push('bob'));
    const both = Promise.all([listen(aliceTab1, 'tab1'), listen(aliceTab2, 'tab2')]);
    gateway.deliver({ event: 'signal.created', userIds: ['alice'], payload: { id: 's1' } });
    await both;
    // Give a stray event to bob time to arrive before asserting it did not.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received.sort()).toEqual(['tab1:s1', 'tab2:s1']);
  });
});

describe('RedisLiveSubscriber', () => {
  it('subscribes to the live channel and relays only valid messages from it', async () => {
    let onMessage: ((channel: string, message: string) => void) | undefined;
    const subscribed: string[] = [];
    const redis: ILiveSubscription = {
      subscribe: (channel) => {
        subscribed.push(channel);
        return Promise.resolve(1);
      },
      on: (_event, listener) => {
        onMessage = listener;
        return redis;
      },
      quit: () => Promise.resolve('OK'),
    };
    const delivered: LiveMessage[] = [];
    await new RedisLiveSubscriber(logger, redis, (m) => delivered.push(m)).start();
    expect(subscribed).toEqual([LIVE_EVENTS_CHANNEL]);

    const message = { event: 'signal.created', userIds: ['u1'], payload: { id: 's1' } };
    onMessage?.(LIVE_EVENTS_CHANNEL, JSON.stringify(message));
    onMessage?.('other', JSON.stringify(message));
    onMessage?.(LIVE_EVENTS_CHANNEL, '{not json');
    onMessage?.(LIVE_EVENTS_CHANNEL, JSON.stringify({ event: 'x', userIds: 'u1' }));
    expect(delivered).toEqual([message]);
  });
});
