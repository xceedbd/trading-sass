import { ExternalServiceError, LoggerFactory } from '@app/core';
import { describe, expect, it, vi } from 'vitest';
import {
  BrokerAuthError,
  BrokerNotReadyError,
  BrokerServerNotFoundError,
  BrokerSymbolNotFoundError,
  BrokerTradeRejectedError,
  MetaApiGateway,
} from '../index.js';

type FetchFn = typeof fetch;
const PROVISIONING = 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai';
const CLIENT = 'https://mt-client-api-v1.london.agiliumtrade.ai';
const MARKET = 'https://mt-market-data-client-api-v1.london.agiliumtrade.ai';
const ACCOUNT = 'acc-123';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const deployedAccount = {
  _id: ACCOUNT,
  state: 'DEPLOYED',
  connectionStatus: 'CONNECTED',
  region: 'london',
  login: '123456',
  server: 'Exness-MT5Trial',
};

/** Routes requests by URL prefix; records every call. */
const fakeMetaApi = (routes: Record<string, (init: RequestInit | undefined) => Response>) =>
  vi.fn<FetchFn>(async (input, init) => {
    const url = urlOf(input);
    const match = Object.keys(routes)
      .sort((a, b) => b.length - a.length)
      .find((prefix) => url.startsWith(prefix));
    if (match === undefined) return json(404, { message: `no route for ${url}` });
    return routes[match]!(init);
  });

const gatewayWith = (fetchFn: FetchFn) =>
  new MetaApiGateway(
    LoggerFactory.silent(),
    { token: 'secret-token' },
    { fetchFn, sleepFn: () => Promise.resolve() },
  );

/** BaseGateway passes URL strings. */
const urlOf = (input: unknown): string => input as string;

const headersOf = (init: RequestInit | undefined) => init?.headers as Record<string, string>;

describe('MetaApiGateway provisioning', () => {
  const request = {
    requestId: 'broker_account_1',
    name: 'Customer MT5',
    server: 'Exness-MT5Trial',
    login: '123456',
    password: 'master-password',
    platform: 'mt5' as const,
  };

  it('creates an account with the token, a stable transaction id and no retry', async () => {
    const fetchFn = fakeMetaApi({
      [`${PROVISIONING}/users/current/accounts`]: () =>
        json(201, { id: ACCOUNT, state: 'DEPLOYED' }),
    });
    const result = await gatewayWith(fetchFn).provisionAccount(request);
    expect(result).toEqual({ status: 'created', providerAccountId: ACCOUNT });

    const [url, init] = fetchFn.mock.calls[0]!;
    expect(urlOf(url)).toBe(`${PROVISIONING}/users/current/accounts`);
    expect(init?.method).toBe('POST');
    expect(headersOf(init)['auth-token']).toBe('secret-token');
    const txId = headersOf(init)['transaction-id'];
    expect(txId).toMatch(/^[0-9a-f]{32}$/);
    expect(txId).toBe(MetaApiGateway.transactionId('broker_account_1'));
    expect(MetaApiGateway.transactionId('broker_account_2')).not.toBe(txId);
    expect(JSON.parse(init?.body as string)).toMatchObject({
      name: 'Customer MT5',
      server: 'Exness-MT5Trial',
      login: '123456',
      password: 'master-password',
      platform: 'mt5',
      magic: 0,
      type: 'cloud-g2',
    });
  });

  it('reports "pending" with the provider wait while broker settings are detected', async () => {
    const fetchFn = fakeMetaApi({
      [`${PROVISIONING}/users/current/accounts`]: () =>
        json(
          202,
          { message: 'Automatic broker settings detection is in progress' },
          {
            'retry-after': '45',
          },
        ),
    });
    await expect(gatewayWith(fetchFn).provisionAccount(request)).resolves.toEqual({
      status: 'pending',
      retryAfterSeconds: 45,
    });
  });

  it('never retries a failed create (the caller retries with the same transaction id)', async () => {
    const fetchFn = fakeMetaApi({ [PROVISIONING]: () => json(503, {}) });
    await expect(gatewayWith(fetchFn).provisionAccount(request)).rejects.toBeInstanceOf(
      ExternalServiceError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('maps broker login errors to messages the customer can act on', async () => {
    const auth = fakeMetaApi({
      [PROVISIONING]: () =>
        json(400, { error: 'ValidationError', message: 'x', details: 'E_AUTH' }),
    });
    await expect(gatewayWith(auth).provisionAccount(request)).rejects.toBeInstanceOf(
      BrokerAuthError,
    );

    const server = fakeMetaApi({
      [PROVISIONING]: () =>
        json(400, {
          error: 'ValidationError',
          details: {
            code: 'E_SRV_NOT_FOUND',
            serversByBrokers: { 'Exness Technologies Ltd': ['Exness-MT5Real', 'Exness-MT5Trial'] },
          },
        }),
    });
    const error = await gatewayWith(server)
      .provisionAccount(request)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BrokerServerNotFoundError);
    expect((error as BrokerServerNotFoundError).suggestions).toEqual([
      'Exness-MT5Real',
      'Exness-MT5Trial',
    ]);
    expect((error as BrokerServerNotFoundError).message).not.toContain('master-password');

    const timezone = fakeMetaApi({
      [PROVISIONING]: () => json(400, { details: 'E_SERVER_TIMEZONE' }),
    });
    await expect(gatewayWith(timezone).provisionAccount(request)).rejects.toBeInstanceOf(
      BrokerNotReadyError,
    );
  });

  it('deploys, undeploys and removes accounts', async () => {
    const fetchFn = fakeMetaApi({ [PROVISIONING]: () => new Response(null, { status: 204 }) });
    const gateway = gatewayWith(fetchFn);
    await gateway.deployAccount(ACCOUNT);
    await gateway.undeployAccount(ACCOUNT);
    await gateway.removeAccount(ACCOUNT);
    expect(
      fetchFn.mock.calls.map(([url, init]) => `${String(init?.method)} ${urlOf(url)}`),
    ).toEqual([
      `POST ${PROVISIONING}/users/current/accounts/${ACCOUNT}/deploy`,
      `POST ${PROVISIONING}/users/current/accounts/${ACCOUNT}/undeploy`,
      `DELETE ${PROVISIONING}/users/current/accounts/${ACCOUNT}`,
    ]);
  });

  it('reads the account state; unknown values become UNKNOWN', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () =>
        json(200, { ...deployedAccount, state: 'SOMETHING_NEW', connectionStatus: undefined }),
    });
    await expect(gatewayWith(fetchFn).getAccountStatus(ACCOUNT)).resolves.toEqual({
      providerAccountId: ACCOUNT,
      state: 'UNKNOWN',
      connectionStatus: 'UNKNOWN',
      region: 'london',
    });
  });
});

describe('MetaApiGateway terminal and market data', () => {
  it('uses the account region hosts, looked up once', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          broker: 'Exness Technologies Ltd',
          currency: 'USD',
          server: 'Exness-MT5Trial',
          balance: 10000.25,
          equity: 10012.5,
          margin: 0,
          freeMargin: 10012.5,
          leverage: 500,
          marginLevel: null,
          tradeAllowed: true,
          type: 'ACCOUNT_TRADE_MODE_DEMO',
        }),
    });
    const gateway = gatewayWith(fetchFn);
    const info = await gateway.getAccountInfo(ACCOUNT);
    expect(info).toEqual({
      broker: 'Exness Technologies Ltd',
      server: 'Exness-MT5Trial',
      currency: 'USD',
      balance: '10000.25',
      equity: '10012.5',
      margin: '0',
      freeMargin: '10012.5',
      leverage: 500,
      tradeAllowed: true,
      type: 'ACCOUNT_TRADE_MODE_DEMO',
    });
    await gateway.getAccountInfo(ACCOUNT);
    const urls = fetchFn.mock.calls.map(([url]) => urlOf(url));
    expect(urls.filter((u) => u.startsWith(PROVISIONING))).toHaveLength(1);
    expect(urls.at(-1)).toBe(`${CLIENT}/users/current/accounts/${ACCOUNT}/account-information`);
  });

  it('refuses terminal calls until the account is deployed', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, { ...deployedAccount, state: 'DEPLOYING' }),
    });
    await expect(gatewayWith(fetchFn).getAccountInfo(ACCOUNT)).rejects.toBeInstanceOf(
      BrokerNotReadyError,
    );
  });

  it('refuses a region that is not a plain host label', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, { ...deployedAccount, region: 'evil.example/x' }),
    });
    await expect(gatewayWith(fetchFn).getPrice(ACCOUNT, 'XAUUSD')).rejects.toBeInstanceOf(
      BrokerNotReadyError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('loads candles oldest first with decimal-string prices', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [MARKET]: () =>
        json(200, [
          {
            symbol: 'XAUUSDm',
            timeframe: '15m',
            time: '2026-12-09T10:15:00.000Z',
            brokerTime: '2026-12-09 12:15:00.000',
            open: 2650.12,
            high: 2652.5,
            low: 2649.01,
            close: 2651.99,
            tickVolume: 1200,
            spread: 12,
            volume: 0,
          },
          {
            symbol: 'XAUUSDm',
            timeframe: '15m',
            time: '2026-12-09T10:00:00.000Z',
            brokerTime: '2026-12-09 12:00:00.000',
            open: 2648.3,
            high: 2650.4,
            low: 2647.9,
            close: 2650.12,
            tickVolume: 980,
            volume: 0,
          },
        ]),
    });
    const before = new Date('2026-12-09T10:30:00.000Z');
    const candles = await gatewayWith(fetchFn).getCandles(ACCOUNT, 'XAUUSDm', 'M15', {
      before,
      limit: 5000,
    });
    expect(candles.map((c) => c.time.toISOString())).toEqual([
      '2026-12-09T10:00:00.000Z',
      '2026-12-09T10:15:00.000Z',
    ]);
    expect(candles[1]).toMatchObject({
      timeframe: 'M15',
      open: '2650.12',
      high: '2652.5',
      close: '2651.99',
      spread: 12,
    });
    expect(candles[0]?.spread).toBeNull();
    const url = new URL(urlOf(fetchFn.mock.calls.at(-1)![0]));
    expect(url.origin + url.pathname).toBe(
      `${MARKET}/users/current/accounts/${ACCOUNT}/historical-market-data/symbols/XAUUSDm/timeframes/15m/candles`,
    );
    expect(url.searchParams.get('startTime')).toBe(before.toISOString());
    expect(url.searchParams.get('limit')).toBe('1000');
  });

  it('reads the current price and keeps the provider subscription', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          symbol: 'EURUSDm',
          bid: 1.05123,
          ask: 1.05131,
          profitTickValue: 1,
          lossTickValue: 1,
          time: '2026-12-09T10:00:01.123Z',
          brokerTime: '2026-12-09 12:00:01.123',
        }),
    });
    const price = await gatewayWith(fetchFn).getPrice(ACCOUNT, 'EURUSDm');
    expect(price).toEqual({
      symbol: 'EURUSDm',
      bid: '1.05123',
      ask: '1.05131',
      time: new Date('2026-12-09T10:00:01.123Z'),
    });
    expect(urlOf(fetchFn.mock.calls.at(-1)![0])).toBe(
      `${CLIENT}/users/current/accounts/${ACCOUNT}/symbols/EURUSDm/current-price?keepSubscription=true`,
    );
  });

  it('rejects malformed provider data instead of trading on it', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () => json(200, { symbol: 'EURUSDm', bid: 'abc', ask: 1, time: 'now' }),
    });
    await expect(gatewayWith(fetchFn).getPrice(ACCOUNT, 'EURUSDm')).rejects.toBeInstanceOf(
      ExternalServiceError,
    );
  });
});

describe('MetaApiGateway trading', () => {
  const order = {
    clientId: 'T0123456789abcdef0123',
    symbol: 'EURUSDm',
    direction: 'BUY' as const,
    orderType: 'LIMIT' as const,
    volume: '0.25',
    openPrice: '1.05',
    stopLoss: '1.048',
    takeProfit: '1.056',
  };

  it('reads the symbol specification as decimal strings', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          symbol: 'XAUUSDm',
          tickSize: 0.001,
          minVolume: 0.01,
          maxVolume: 200,
          volumeStep: 0.01,
          contractSize: 100,
          digits: 3,
          profitCurrency: 'USD',
        }),
    });
    await expect(gatewayWith(fetchFn).getSymbolSpec(ACCOUNT, 'XAUUSDm')).resolves.toEqual({
      symbol: 'XAUUSDm',
      digits: 3,
      tickSize: '0.001',
      contractSize: '100',
      minVolume: '0.01',
      maxVolume: '200',
      volumeStep: '0.01',
      profitCurrency: 'USD',
    });
    expect(urlOf(fetchFn.mock.calls.at(-1)![0])).toBe(
      `${CLIENT}/users/current/accounts/${ACCOUNT}/symbols/XAUUSDm/specification`,
    );
  });

  it('maps an unknown symbol to BrokerSymbolNotFoundError', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () => json(404, { error: 'NotFoundError', message: 'Symbol not found' }),
    });
    await expect(gatewayWith(fetchFn).getSymbolSpec(ACCOUNT, 'NOPE')).rejects.toBeInstanceOf(
      BrokerSymbolNotFoundError,
    );
  });

  it('sends a pending order once with our client id', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          numericCode: 10008,
          stringCode: 'TRADE_RETCODE_PLACED',
          message: 'Order placed',
          orderId: '46870472',
        }),
    });
    await expect(gatewayWith(fetchFn).placeOrder(ACCOUNT, order)).resolves.toEqual({
      retcode: 10008,
      orderId: '46870472',
      positionId: null,
    });
    const [url, init] = fetchFn.mock.calls.at(-1)!;
    expect(urlOf(url)).toBe(`${CLIENT}/users/current/accounts/${ACCOUNT}/trade`);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({
      actionType: 'ORDER_TYPE_BUY_LIMIT',
      symbol: 'EURUSDm',
      volume: 0.25,
      openPrice: 1.05,
      stopLoss: 1.048,
      takeProfit: 1.056,
      clientId: 'T0123456789abcdef0123',
    });
  });

  it('sends a market sell without an open price', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          numericCode: 10009,
          stringCode: 'TRADE_RETCODE_DONE',
          orderId: 1,
          positionId: 2,
        }),
    });
    const { openPrice: _unused, ...market } = order;
    const result = await gatewayWith(fetchFn).placeOrder(ACCOUNT, {
      ...market,
      direction: 'SELL',
      orderType: 'MARKET',
      stopLoss: '1.06',
      takeProfit: '1.04',
    });
    expect(result).toEqual({ retcode: 10009, orderId: '1', positionId: '2' });
    const body = JSON.parse(fetchFn.mock.calls.at(-1)![1]?.body as string);
    expect(body.actionType).toBe('ORDER_TYPE_SELL');
    expect(body).not.toHaveProperty('openPrice');
  });

  it('turns an MT error inside HTTP 200 into a rejection', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          numericCode: 10019,
          stringCode: 'TRADE_RETCODE_NO_MONEY',
          message: 'Not enough money',
        }),
    });
    const error = await gatewayWith(fetchFn)
      .placeOrder(ACCOUNT, order)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BrokerTradeRejectedError);
    expect(error).toMatchObject({ statusCode: 422, retcode: 10019 });
  });

  it('never retries an order on a server error', async () => {
    const trade = vi.fn(() => json(503, { message: 'unavailable' }));
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [`${CLIENT}/users/current/accounts/${ACCOUNT}/trade`]: trade,
    });
    await expect(gatewayWith(fetchFn).placeOrder(ACCOUNT, order)).rejects.toBeInstanceOf(
      ExternalServiceError,
    );
    expect(trade).toHaveBeenCalledTimes(1);
  });

  it('refuses a client id longer than MetaApi allows', async () => {
    const fetchFn = fakeMetaApi({ [PROVISIONING]: () => json(200, deployedAccount) });
    await expect(
      gatewayWith(fetchFn).placeOrder(ACCOUNT, { ...order, clientId: 'x'.repeat(27) }),
    ).rejects.toBeInstanceOf(RangeError);
  });
});

describe('MetaApiGateway positions and position actions', () => {
  const tradeOk = () =>
    json(200, {
      numericCode: 10009,
      stringCode: 'TRADE_RETCODE_DONE',
      message: 'Request completed',
    });

  it('reads positions and pending orders with our client ids', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [`${CLIENT}/users/current/accounts/${ACCOUNT}/positions`]: () =>
        json(200, [
          {
            id: 46648037,
            type: 'POSITION_TYPE_SELL',
            symbol: 'EURUSDm',
            time: '2026-12-09T10:00:00.000Z',
            openPrice: 1.05782,
            currentPrice: 1.05307,
            volume: 0.1,
            stopLoss: 1.06,
            clientId: 'Tabc',
          },
          {
            id: '2',
            type: 'POSITION_TYPE_BUY',
            symbol: 'XAUUSDm',
            time: '2026-12-09T10:00:00.000Z',
            openPrice: 2650.5,
            currentPrice: 2651,
            volume: 0.02,
            stopLoss: 0,
          },
        ]),
      [`${CLIENT}/users/current/accounts/${ACCOUNT}/orders`]: () =>
        json(200, [
          { id: '77', symbol: 'EURUSDm', type: 'ORDER_TYPE_BUY_LIMIT', clientId: 'Tdef' },
        ]),
    });
    const gateway = gatewayWith(fetchFn);
    await expect(gateway.getPositions(ACCOUNT)).resolves.toEqual([
      {
        id: '46648037',
        symbol: 'EURUSDm',
        direction: 'SELL',
        volume: '0.1',
        openPrice: '1.05782',
        currentPrice: '1.05307',
        stopLoss: '1.06',
        takeProfit: null,
        clientId: 'Tabc',
        openedAt: new Date('2026-12-09T10:00:00.000Z'),
      },
      expect.objectContaining({ id: '2', direction: 'BUY', stopLoss: null, clientId: null }),
    ]);
    await expect(gateway.getOrders(ACCOUNT)).resolves.toEqual([
      { id: '77', symbol: 'EURUSDm', clientId: 'Tdef' },
    ]);
  });

  it('reads a position’s deals oldest first with entry and reason', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, [
          {
            id: '3',
            entryType: 'DEAL_ENTRY_OUT',
            price: 1.059,
            volume: 0.05,
            profit: 45.5,
            commission: -0.2,
            swap: -0.1,
            time: '2026-12-09T14:00:00.000Z',
            reason: 'DEAL_REASON_TP',
          },
          {
            id: '1',
            entryType: 'DEAL_ENTRY_IN',
            price: 1.05,
            volume: 0.1,
            profit: 0,
            commission: -0.4,
            time: '2026-12-09T10:00:00.000Z',
          },
          { id: '0', type: 'DEAL_TYPE_BALANCE', profit: 100, time: '2026-12-09T09:00:00.000Z' },
        ]),
    });
    const deals = await gatewayWith(fetchFn).getDealsByPosition(ACCOUNT, '46648037');
    expect(urlOf(fetchFn.mock.calls.at(-1)![0])).toBe(
      `${CLIENT}/users/current/accounts/${ACCOUNT}/history-deals/position/46648037`,
    );
    expect(deals).toEqual([
      expect.objectContaining({ id: '1', entry: 'IN', price: '1.05', swap: '0', reason: null }),
      expect.objectContaining({
        id: '3',
        entry: 'OUT',
        volume: '0.05',
        profit: '45.5',
        commission: '-0.2',
        reason: 'TP',
      }),
    ]);
  });

  it('sends modify, partial close and cancel once each', async () => {
    const fetchFn = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: tradeOk,
    });
    const gateway = gatewayWith(fetchFn);
    await gateway.modifyPosition(ACCOUNT, {
      positionId: '9',
      stopLoss: '1.0502',
      takeProfit: '1.065',
    });
    await gateway.closePositionPartially(ACCOUNT, { positionId: '9', volume: '0.05' });
    await gateway.cancelOrder(ACCOUNT, '77');
    const bodies = fetchFn.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(init?.body as string) as unknown);
    expect(bodies).toEqual([
      { actionType: 'POSITION_MODIFY', positionId: '9', stopLoss: 1.0502, takeProfit: 1.065 },
      { actionType: 'POSITION_PARTIAL', positionId: '9', volume: 0.05 },
      { actionType: 'ORDER_CANCEL', orderId: '77' },
    ]);
  });

  it('turns a refused action into a rejection and never retries a partial close', async () => {
    const refused = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () =>
        json(200, {
          numericCode: 10016,
          stringCode: 'TRADE_RETCODE_INVALID_STOPS',
          message: 'Invalid stops',
        }),
    });
    await expect(
      gatewayWith(refused).modifyPosition(ACCOUNT, {
        positionId: '9',
        stopLoss: '2',
        takeProfit: null,
      }),
    ).rejects.toBeInstanceOf(BrokerTradeRejectedError);

    const down = fakeMetaApi({
      [PROVISIONING]: () => json(200, deployedAccount),
      [CLIENT]: () => json(503, {}),
    });
    await expect(
      gatewayWith(down).closePositionPartially(ACCOUNT, { positionId: '9', volume: '0.05' }),
    ).rejects.toBeInstanceOf(ExternalServiceError);
    expect(down.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });
});
