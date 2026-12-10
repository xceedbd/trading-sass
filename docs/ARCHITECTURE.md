# System Architecture

_Status: proposed, for review. Stack set by the owner: **Next.js + TypeScript +
Tailwind CSS** (frontend), **Node.js + Express + Prisma + MySQL** (backend).
Style: **class-based modular architecture** for reuse._

---

## 1. High-level view

```
                    ┌──────────────────────────┐
   Customer ──────▶ │  apps/web  (Next.js)     │  browser push (service worker)
   Admin    ──────▶ │  dashboard, charts, admin│
                    └────────────┬─────────────┘
                                 │ HTTPS (REST /api/v1) + WebSocket (Socket.IO)
                    ┌────────────▼─────────────┐
                    │  apps/api  (Express)     │  auth, users, subscriptions,
                    │  REST + WS gateway       │  broker accounts, signals, trades
                    └──┬──────────┬────────────┘
                       │          │ enqueue jobs
                 Prisma│   ┌──────▼───────┐
                ┌──────▼─┐ │ Redis        │ (BullMQ queues, cache, pub/sub)
                │ MySQL  │ └──────┬───────┘
                └──────▲─┘        │ consume
                       │   ┌──────▼──────────────────────────────────────┐
                       └───┤ apps/worker (Node, same codebase)           │
                           │  • MarketDataWorker  (candles from feed)    │
                           │  • AnalysisWorker    (runs analysis-engine) │
                           │  • SignalDispatcher  (fan-out to users)     │
                           │  • ExecutionWorker   (orders via broker)    │
                           │  • TradeManager      (partial close, BE)    │
                           │  • NotificationWorker(Telegram, push)       │
                           │  • BillingWorker     (renewals, expiry)     │
                           └──┬───────────┬─────────────┬────────────────┘
                              │           │             │
                        MetaApi.cloud  Claude API   NOWPayments / Telegram
                     (MT4/MT5 brokers) (explanations) (USDT)      (alerts)
```

Why a separate worker process: analysis and trade execution must keep running
regardless of web traffic, must retry safely, and must scale independently.
Why Redis (an addition to the stated stack): BullMQ job queues, distributed
locks (one execution per signal per account), rate limiting, and Socket.IO
fan-out. MySQL stays the source of truth.

---

## 2. Repository layout (monorepo)

pnpm workspaces + Turborepo. One language (TypeScript) end-to-end, shared
types between frontend, API and engine.

```
trading-sass/
├── apps/
│   ├── web/                 # Next.js (App Router) + Tailwind
│   ├── api/                 # Express HTTP + WebSocket server
│   └── worker/              # BullMQ workers (same modules as api)
├── packages/
│   ├── core/                # base classes, errors, logger, config, DI container
│   ├── database/            # Prisma schema, client, migrations, seed
│   ├── analysis-engine/     # pure TS detectors + signal builder (no I/O)
│   ├── backtester/          # replays candles through analysis-engine
│   ├── broker-gateway/      # IBrokerGateway + MetaApiGateway (+ future adapters)
│   ├── llm/                 # ClaudeClient (ILlmClient) + SignalExplainer/PriceGuard
│   ├── notifications/       # Telegram + Web Push channels, Notifier, quiet hours
│   ├── shared/              # DTOs, zod schemas, enums, constants (web + api)
│   └── ui/                  # shared React components (later reused by mobile web)
├── docs/                    # SPEC, ARCHITECTURE, RESEARCH, rules, TASKS log
└── .github/workflows/       # CI: lint, typecheck, test, build
```

---

## 3. Backend: class-based modular design

Every feature is a **module** with the same class layers. Base classes live in
`packages/core` so each module only writes what is specific to it.

```
apps/api/src/modules/<feature>/
├── <feature>.module.ts        # registers classes in the DI container + routes
├── <feature>.controller.ts    # class XController extends BaseController
├── <feature>.service.ts       # class XService extends BaseService (business rules)
├── <feature>.repository.ts    # class XRepository extends BaseRepository<Model>
├── <feature>.routes.ts        # Express Router wiring controller methods
├── dto/                       # zod schemas (from packages/shared)
└── __tests__/
```

### Core base classes (`packages/core`)

| Class | Responsibility |
|---|---|
| `BaseController` | `ok()`, `created()`, `paginated()` helpers; wraps async handlers; maps `AppError` to HTTP |
| `BaseService` | logger, transaction helper (`this.tx(fn)`), event emitter access |
| `BaseRepository<T>` | generic `findById`, `findMany(paginate, filters)`, `create`, `update`, `softDelete` over a Prisma delegate |
| `BaseModule` | `register(container)` + `routes()` contract; `App` loads modules from a list |
| `BaseWorker<TJob>` | BullMQ worker wrapper: retries, backoff, idempotency key, metrics, graceful shutdown |
| `BaseGateway` | HTTP client with retry, timeout, circuit breaker for external APIs |
| `AppError` (+ `NotFoundError`, `ValidationError`, `ForbiddenError`, `PaymentRequiredError`) | typed errors |
| `ValidationPipe` | validates `body/query/params` with zod, returns typed DTO |
| `Config` | typed env loading + validation at boot (fails fast) |
| `Logger` | pino, request id, redaction of secrets (`password`, `token`) |
| `Container` | DI using **tsyringe** (constructor injection, interfaces via tokens) |

Example:

```ts
@injectable()
export class SignalService extends BaseService {
  constructor(
    private readonly signals: SignalRepository,
    private readonly subscriptions: SubscriptionService,
    @inject(TOKENS.EventBus) private readonly events: IEventBus,
  ) { super(); }

  async listForUser(userId: string, q: ListSignalsDto) {
    const pairs = await this.subscriptions.allowedSymbols(userId);
    return this.signals.findMany({ ...q, symbolIn: pairs });
  }
}
```

### Modules

| Module | Main classes | Notes |
|---|---|---|
| `auth` | `AuthService`, `AccountService`, `SessionService`, `AccessTokenService` (JWT HS256), `PasswordHasher` (argon2id), `SecureTokens` (HMAC-stored tokens), `AuthGuard`, `TwoFactorService` + `Totp` (RFC 6238; seed encrypted with core `SecretBox`; each code usable once) | access token 15 min (`Authorization: Bearer`) + rotating refresh token `<sessionId>.<secret>` in an httpOnly SameSite=Strict cookie on `/api/v1/auth`; reusing an old refresh token revokes the session; emails go through `IMailer` (`TOKENS.Mailer`) |
| `users` | `UserService`, `UserRepository` | profile, country (`UserRepository` lives in `auth` until this module exists) |
| `settings` | `SettingsService`, `SettingsRepository` | typed access to admin-editable `app_settings` (blocked countries, legal versions, kill switch); bad values fall back to defaults |
| `consents` | `ConsentsService`, `EligibilityService` | versioned ToS/Risk/Privacy consents (current versions in `LEGAL_VERSIONS`); `EligibilityService.assertCanSubscribe` = country not blocked + current consents (FR-4) |
| `plans` | `PlansService`, `PlansRepository`, `PlanMapper` | tiers & prices editable by admins (`PATCH /plans/:id`); deactivate instead of delete; `getActiveByCode` for checkout |
| `subscriptions` | `SubscriptionService`, `EntitlementService` | active? which symbols? trial? |
| `billing` | `BillingService` (API) over the shared `@app/billing` package: `InvoiceIssuer`, `PaymentProcessor`, `SubscriptionSweeper`, `SubscriptionLifecycle` (pure), repositories; `IPaymentGateway` → `NowPaymentsGateway` | `POST /billing/checkout` (re-uses an open invoice), `GET /billing/invoices`, `GET /billing/subscription`, signed IPN at `POST /billing/webhooks/nowpayments` (idempotent via `payment_webhooks`), admin mark-paid. Worker `BillingWorker` (queue `billing`) sweeps ACTIVE→GRACE→EXPIRED and issues renewal invoices. 503 until NOWPayments keys are set |
| `broker-accounts` | `BrokerAccountService`, `IBrokerGateway` | connect/disconnect, status, balance |
| `symbols` | `SymbolsService`, `SymbolsRepository`, `SymbolMapsRepository`, `SymbolMapper` | `GET /symbols` (active, public); admin `GET /symbols/admin` (with maps), `POST`, `PATCH /:id` (name fixed), `DELETE /:id` (hide), `GET/PUT /:id/maps` (one row per broker server), `DELETE /:id/maps/:mapId`; `specFor(symbolId, brokerServer)` gives the broker symbol + lot rules (platform name and 0.01 lots when unmapped) |
| `market-data` | `CandleRepository`, `CandleAggregator`, `MarketFeedService` | M1 ingest, resample all TFs |
| `analysis` (worker, F-028) | `AnalysisWorker` → `AnalysisService`, `SignalTracker`, `AnalysisRepository` (`apps/worker/src/jobs/analysis`) | on each `candle.closed` job: an M1 close moves open signals through `SignalLifecycle` (PENDING → TRIGGERED → TP1_HIT → TP_HIT/BREAKEVEN/SL_HIT, EXPIRED; result in R); the close of a style's finest entry TF (SCALP M1, DAY M5, SWING H1) runs that style's active engine config on the last 300 closed bars per TF (same as the backtester) and stores the signal + analysis snapshot; unique `dedupeKey` ⇒ a re-delivered close never duplicates |
| `signals` | `SignalService`, `SignalExplainer` (`ILlmClient` → `ClaudeClient`) | stores signals + AI text |
| `trading` | `OrderService`, `RiskManager`, `PositionSizer`, `TradeManager`, `DailyLossGuard` | manual + auto |
| `notifications` | `NotificationService`, `INotificationChannel` → `TelegramChannel`, `WebPushChannel` | user preferences |
| `backtests` | `BacktestsService`, `BacktestsRepository`, `BacktestMapper` | admin `POST /admin/backtests` (QUEUED run + job `backtest:<runId>` on queue `backtest` via `IJobQueue`), `GET /admin/backtests`, `/:id`, `/:id/trades`. Worker `BacktestWorker` → `BacktestRunService` loads the engine config version + candles (lookback history ×2), runs `BacktestRunner` per symbol, stores metrics (+ `bySymbol`) and trades; retry clears the earlier attempt, DONE runs are skipped, bad config ⇒ FAILED without retry |
| `engine-configs` | `EngineConfigsService`, `EngineConfigsRepository`, `EngineConfigMapper` | admin `GET /admin/engine-configs` (?style), `GET /defaults/:style`, `GET /:id`, `POST /` (new version = last + 1, checked with `EngineConfig.parse` from `@app/analysis-engine`, unknown top-level groups refused, stored **resolved** via `EngineConfig.toParams()` so later default changes never alter an old version; versions are never edited), `POST /:id/activate` (only active version of its style; live analysis picks it up on the next candle). Both writes audited (`ENGINE_CONFIG_CREATE` / `ENGINE_CONFIG_ACTIVATE`) |
| `audit` | `AuditService`, `AuditRepository`; `RequestContext` (AsyncLocalStorage, `src/http/request-context.ts`) | `AuditService.record({ actorId, action, entity, entityId, meta })` from any service: IP defaults to the current request's, never secrets in `meta`, a failed write is logged and never fails the action. Actions = shared `AUDIT_ACTIONS` (LOGIN, PASSWORD_RESET, TWO_FACTOR_ON/OFF, BROKER_CONNECT/REMOVE, AUTO_TRADE_ON/OFF, RISK_SETTINGS_UPDATE, TRADE_PLACE, USER_SUSPEND/REACTIVATE, KILL_SWITCH_ON/OFF, PLAN_*, SYMBOL_*, INVOICE_MARK_PAID, ENGINE_CONFIG_*, BACKTEST_START). Writes that must commit with their change (suspend, engine configs, auto trading) stay inside their repository transaction. Admin `GET /admin/audit-logs` (action, actor id/email, entity, entityId, from/to; paginated) |
| `monitoring` | `MonitoringService`, `MonitoringRepository` (Redis via core `MonitorStore`, `API_TOKENS.Monitor` box), `MetricsFormatter` | `GET /monitoring/status` (admin): worker report + live checks (worker heartbeat > 5 min ⇒ fail, report > 5 min old ⇒ fail), worst status; `GET /monitoring/metrics`: Prometheus text (queues incl. oldest waiting age, heartbeat age, check status 0/1/2), bearer `METRICS_TOKEN`, 404 when unset |
| `admin` | `AdminService`, `AdminRepository`, `AdminMapper`; core `IQueueMonitor` (`TOKENS.QueueMonitor`: `BullQueueMonitor` on Redis, `StaticQueueMonitor` without Redis/in tests) | `GET /admin/overview` (users by status, subscriptions by status/plan, MRR = plan price × ACTIVE subs, signals, trades today in UTC, queue counts; Redis trouble ⇒ empty queue list, rest still shown), `GET /admin/users` (q = email/name, status, paginated), `GET /admin/users/:id`, `PUT /admin/users/:id/status` (SUSPENDED revokes every session + turns auto trading off in one transaction with an audit row; ACTIVE restores, or PENDING_VERIFICATION if the email was never verified; not yourself, not admins, not BANNED), `GET /admin/queues/:queue/failed` (no job data). Guards sit on each route because `/admin` is shared with `backtests`. Plans/symbols admin stay in their modules; engine params = F-041 |
| `audit` | `AuditLogService` | append-only log of sensitive actions |

Interfaces (`IBrokerGateway`, `IPaymentGateway`, `INotificationChannel`,
`ILlmClient`) are the reuse points: new broker, payment provider, alert channel
or AI vendor = **one new class**, no changes to services.

### Broker gateway (`packages/broker-gateway`, F-017)

- `IBrokerGateway`: `provisionAccount` (returns `created` or `pending` with
  the provider's wait), `deployAccount`, `undeployAccount`, `removeAccount`,
  `getAccountStatus`, `getAccountInfo`, `getCandles` (oldest first, ≤ 1000),
  `getPrice`. All prices and money are decimal strings.
- `MetaApiGateway` talks to MetaApi's REST APIs: the provisioning host, and
  per-region client and market-data hosts (`mt-client-api-v1.<region>…`,
  `mt-market-data-client-api-v1.<region>…`). The region is read once per
  account (only when `DEPLOYED`) and must be a plain host label.
- Account creation is never retried by the HTTP layer; the `transaction-id`
  header is derived from our `BrokerAccount.id`, so our own retries resume the
  same provisioning. The password goes straight into that one request body.
- Provider errors become domain errors: `E_AUTH` → `BrokerAuthError`,
  `E_SRV_NOT_FOUND` → `BrokerServerNotFoundError` (with suggested servers),
  `E_SERVER_TIMEZONE` / not deployed → `BrokerNotReadyError`. Core
  `BaseGateway.mapErrorResponse` is the hook for this.
- `PollingPriceStream` emits changed prices per symbol (v1 polls
  `current-price` with `keepSubscription`; a WebSocket stream can replace it
  behind the same API).

### Market data (`packages/market-data`, worker `market-data` queue)

- `MarketFeedService.backfill` loads broker M1/H1/D1 history from the feed
  account (`IBrokerGateway.getCandles`, paging back 1000 at a time) and
  resamples the rest; `poll` (every `MARKET_POLL_INTERVAL_MS`) stores new
  closed M1 candles and `CandleCloser` closes higher timeframes.
- Each timeframe is built from the nearest lower one it nests in
  (M2–M30 and H1 from M1, H4–D1 from H1, W1/MN1 from D1) by
  `CandleResampler`; `TimeBuckets` aligns buckets to the broker's server
  midnight (`FEED_SERVER_OFFSET_MINUTES`) and MT weeks (Sunday).
- Every closed candle (M1 included) becomes one `candle.closed` job on the
  `analysis` queue, id `candle:<symbolId>:<tf>:<openTimeMs>`, so a re-poll
  never duplicates it.

### Entitlement (`packages/billing`, F-030)

- `EntitlementService` answers who gets which signals: subscription in
  TRIAL/ACTIVE/GRACE, chosen pairs (`user_symbols`, oldest first, up to
  `plan.maxSymbols`) and chosen styles that the plan allows. API
  `/me/symbols` saves the whole list; the worker's dispatch (F-032) asks
  `entitledUsers(symbolId, style)`.

### Risk (`packages/trading`, F-035)

- `PositionSizer.size()` turns balance x risk % and the stop distance
  (contract size, quote-to-account rate) into a lot, rounded **down** to
  `lotStep`, capped at `maxLot`; below `minLot` it refuses
  (`BELOW_MIN_LOT`) rather than over-risking. decimal.js only.
- `DailyLossGuard` keeps one `daily_risk_states` row per user per broker
  day (`FEED_SERVER_OFFSET_MINUTES`): the first check stores the starting
  balance, closed trades add realized P&L, reaching `dailyLossLimitPct`
  halts auto trading until the next broker day (`newlyHalted` once, for the
  RISK_HALT alert).
- `KillSwitch` (`app_settings.AUTO_TRADING_KILL_SWITCH`; bare boolean or
  `{halted, reason, at, by}`) fails closed on a malformed value.
- `RiskGate.check()` combines kill switch, auto-traded styles, daily halt,
  max open trades and max spread; F-037's ExecutionWorker calls it before
  every auto order. API `/risk` (customer settings + today's state) and
  `/risk/kill-switch` (admin).

### Manual trades (API `trades`, F-036)

- `GET /trades/preview` pre-fills the ticket from a visible signal on one of
  the customer's TRADING + CONNECTED accounts: live price decides MARKET
  (entry reached) or LIMIT, the lot comes from `PositionSizer` with the
  broker's symbol spec and `QuoteConverter` (profit currency → account
  currency via the broker's own pairs, affixes kept).
- `POST /trades` stores the trade QUEUED under the client's
  `idempotencyKey` **before** calling `placeOrder` (clientId = trade id,
  POST never retried). Rejection ⇒ REJECTED (422); unclear answer ⇒ FAILED
  (502) and a retry with the same key returns it instead of resending.
- `ALLOW_LIVE_TRADING` (default false) blocks real-money accounts (403)
  until launch; development trades only on demo accounts.

### Alerts (`packages/notifications`, worker `notifications` queue, F-031)

- `Notifier.notify({ userId, type, title, body, url?, signalId? })` stores an
  IN_APP row, asks `NotificationPolicy` (per-event switches, channel
  switches, quiet hours in the user's time zone; RISK_HALT ignores quiet
  hours) which channels to use, stores one QUEUED row per channel and
  enqueues `send` with id `notify:<id>`. A signal alert is recorded once per
  user (`signalId` + type).
- `NotificationSender` (worker, limiter 25 jobs/s) delivers a row through
  `INotificationChannel`: `TelegramChannel` (Bot API on `BaseGateway`,
  token only in the base URL) or `WebPushChannel` (`web-push`, VAPID).
  Blocked bot ⇒ Telegram unlinked; 404/410 push ⇒ subscription deleted;
  429/5xx ⇒ BullMQ retry; other 4xx ⇒ row FAILED. Finished rows never resend.
- API `/notifications`: settings + preferences, one-time `t.me` deep link
  (`AuthToken` TELEGRAM_LINK, 15 min) redeemed by the bot webhook
  (`X-Telegram-Bot-Api-Secret-Token`), push subscriptions, in-app list.
- Web `/settings/alerts` (F-031b): preferences form (quiet hours default to
  the browser's time zone), Connect Telegram, and `PushRegistrar`
  (`@/lib/notifications`) which registers `public/sw.js` and posts the
  `PushSubscription` JSON. The service worker shows `{ title, body, url }`
  and only opens same-origin URLs on click.

### Signal dispatch + live events (worker `signal-dispatch` queue, F-032)

- `AnalysisService` tells `SignalListeners` about each new signal:
  `DispatchScheduler` (job `dispatch:<signalId>`) and, with an API key,
  `ExplanationScheduler`. Dispatch does not wait for the AI text.
- `SignalDispatcher` skips closed/expired signals, asks
  `EntitlementService.entitledUsers(symbolId, style)`, calls
  `Notifier.notify` (type SIGNAL_NEW, once per user and signal, so retries
  don't repeat alerts) and publishes one `LiveMessage` `{ event, userIds,
  payload: SignalAlertDto }` on Redis channel `live:events`.
- API: `LiveGateway` (Socket.IO, path `/api/v1/live`) checks the access
  token from `auth.token` at connect and puts the socket in room
  `user:<id>`; `RedisLiveSubscriber` relays `live:events` to those rooms.
  Every API instance subscribes, so it scales without a Socket.IO adapter.
  Event names live in `LIVE_EVENTS` (`@app/shared`).

### Broker accounts (API `broker-accounts` module, F-034)

- Connect: plan check (`maxBrokerAccounts`, entitled subscription) → row
  PENDING (no password column) → `IBrokerGateway.provisionAccount` with
  request id `<rowId>.<createdAt ms>` (up to 3 tries in the request while
  MetaApi detects the broker; then 202 and the user submits again, which
  resumes the same request) → `deployAccount` → DEPLOYING. Wrong
  login/server soft-deletes the attempt. A removed login is reopened with a
  new `createdAt`, so MetaApi gets a new request id.
- Refresh: provider state → PENDING/DEPLOYING/CONNECTED/DISCONNECTED/ERROR;
  once connected, balance/equity/currency/leverage, demo flag and access
  type (`tradeAllowed` false ⇒ READONLY ⇒ auto-trade off).
- Remove: provider DELETE (404 tolerated), then REMOVED + `deletedAt`;
  trades keep their account row.
- Gateway is boxed at `API_TOKENS.Broker` (`null` without METAAPI_TOKEN ⇒
  503); tests pass `brokerGateway` to `buildTestApp`.

### Signal pages (API `signals` module, web `/signals`, F-033)

- `SignalsService.scope(caller)`: admins see all signals; customers see the
  symbol/style pairs `EntitlementService.forUser` marks entitled now. A
  signal outside the scope answers 404. Stats: win rate = TP_HIT /
  (TP_HIT + SL_HIT); total/average R from `resultR`.
- `/signals/:id/candles`: the signal's entry timeframe (snapshot
  `scenario.entryTimeframe`, else the finest listed entry TF), 150 bars
  before it and 30 after it closed.
- Web: `api.signals` + `live` (`LiveClient`, one Socket.IO connection per
  tab, token from `session`, one refresh on refusal). New signals go on top
  of the cached first page. The chart (`lightweight-charts` 5) draws
  `chartLevels(signal)` as price lines; prices become numbers only there.
- E2E fakes the live socket with `page.routeWebSocket` (engine.io v4
  frames) in `e2e/fake-signals.ts`.

### AI explanations (`packages/llm`, worker `explanation` queue, F-029)

- The rule engine decides; the LLM only explains. When `AnalysisService`
  stores a new signal, `ExplanationScheduler` enqueues `explain` with id
  `explain:<signalId>` on the `explanation` queue.
- `SignalExplainer` sends the stored signal (levels, confluences,
  timeframes, snapshot) as JSON to `ILlmClient` (`ClaudeClient`, official
  SDK, `ANTHROPIC_MODEL` default `claude-opus-5-5`, server-side refusal
  fallbacks). `PriceGuard` rejects text with any number that is not in that
  JSON (rule numbers 1, 2, 3, 50, 100 and short timeframe labels aside); one
  retry names the stray numbers, then the signal stays without text.
- Written once (`explanation IS NULL` guard). Rate limits/outages retry via
  BullMQ; refusals and ungrounded text are final. No key ⇒ queue off.

### Analysis engine (`packages/analysis-engine`)

Pure, synchronous, no database or network ⇒ same code in live trading,
backtester and unit tests.

```
SwingDetector, StructureAnalyzer (BOS/CHoCH, protected/targeted),
ZoneDetector (pivot, range, FVG, breaker/flip), LiquidityDetector (EQH/EQL,
trendline, curved), RangeDetector (premium/discount, deviation),
BollingerRangeDetector, OrderFlowStateMachine, WyckoffDetector,
ConfluenceScorer, ScenarioBuilder, RiskRewardCalculator, SignalBuilder
```
Each implements `IDetector<I, O>`; a `StylePipeline` (Swing/Day/Scalp) is a
class composed from detectors + a versioned `EngineConfig`. Rules are in
[DETECTION_RULES.md](./DETECTION_RULES.md).

- Input is a `CandleSeries` (closed candles, oldest first) built from feed
  candles with decimal-string prices and the symbol's `digits`. `PriceScale`
  turns prices into exact integer **points**; every price comparison inside
  the engine uses points and outputs convert back with `toPrice`. ATR and
  weights are floats used only as thresholds.
- Params are zod-parsed config classes (`StructureConfig`, …) with
  DETECTION_RULES defaults; invalid input/config throws `EngineError`
  (the engine does not depend on `@app/core`; the API/worker map it).
- Structure: `AtrIndicator` → `SwingDetector` (fractal + ATR significance,
  `confirmedAt` = first bar the swing is known) → `StructureAnalyzer`
  (BOS/CHoCH, protected/targeted, staircase). `MarketStructureDetector` runs
  both external (TF fractal size) and internal (`n = 1`, inside the current
  leg) structure; `BiasVoter` combines HTF trends per style.
- Zones: `ZoneDetector` takes the series, ATR and external structure (plus
  optional ranges, sweeps, HTF bias and dealing range) and returns FVGs and
  zones with status, role (extreme/decisional) and score; `PoiSelector`
  picks the POI for a bias. Every zone has a deterministic id and a
  `createdAt` bar.
- Liquidity: `LiquidityDetector` takes the series, ATR and swings and
  returns pools (swing, equal, trendline) with how each ended (swept or
  taken), the sweeps list (input to `ZoneDetector`), and the buy-side /
  sell-side map.
- Ranges: `RangeDetector` (significant ranges with deviations and
  breakouts; also the `ranges` input of `ZoneDetector`),
  `DealingRange.current` + `PremiumDiscount` (premium/discount of the
  current leg or range), `BollingerRangeDetector` (squeeze regime and
  re-entry signals, a confluence only).
- Order flow: `OrderFlowStateMachine` turns ranges + structure + zones of
  one timeframe into RIMC cycles (run it on internal structure for internal
  order flow); `FractalOrderFlow.confirm` checks an LTF continuation inside
  an HTF/MTF POI.
- Signals (F-026): `EngineConfig.parse({ style, version, params })` (the
  `engine_configs` row) composes every detector config plus signal params
  (owner floors: ≥ 3 confluences, RR ≥ 3; TP1 fixed at 1:2).
  `StylePipeline.for(config).run({ symbol, digits, candles per TF,
  spreadPoints?, hasOpenSignal? })` runs `TimeframeAnalyzer` per timeframe,
  `BiasVoter`, `ScenarioBuilder` (POI on structure TFs, else bias TFs lowest
  first → `LtfTriggerFinder` on entry TFs → entry/SL/target),
  `ConfluenceScorer`, `RiskRewardCalculator` and `SignalBuilder` (filters).
  It returns the `SignalCandidate` (decimal strings, `dedupeKey`,
  `expiresAt` from the last bar's close, no clock) or the rejection codes,
  plus every timeframe analysis for the snapshot.
- Backtester (`packages/backtester`, F-027): `BacktestRunner.run({ symbol,
  digits, config, candles per TF, options: { from, to, lookbackBars,
  costs } })` calls the same `StylePipeline` at every close of the finest
  entry-timeframe bar, giving it only the candles closed by then (last
  `lookbackBars`, default 300; live analysis must use the same window).
  `TradeSimulator` follows each signal on execution candles (pending limit
  → expiry, or fill → SL / TP1 50 % + stop to entry / final TP; stop first
  when a bar hits both; spread + commission charged in R).
  `MetricsCalculator` gives win rate, expectancy, profit factor, max
  drawdown, planned RR and trades per month, in R.
- No repainting: a detector run on the first k bars returns exactly what the
  full run reports before bar k (prefix tests enforce this).

---

## 4. Frontend (`apps/web`)

- Next.js App Router, TypeScript, Tailwind CSS, **TanStack Query** for API
  state, **zod** forms (react-hook-form), **Socket.IO client** for live
  signals/prices.
- Charts: **TradingView Lightweight Charts** (free, Apache-2.0) with custom
  overlays for zones, FVGs, liquidity lines, entry/SL/TP boxes.
- Class-based API layer: `ApiClient` (base, auth refresh, errors) →
  `SignalsApi`, `TradesApi`, `BrokerAccountsApi`… (reused by mobile app later).
- Pages: landing/pricing, auth, onboarding (plan → payment → broker connect →
  pick symbols → risk settings → alerts), dashboard, signal detail with chart
  + AI explanation, trades/history, settings, admin area.
- Service worker for Web Push; PWA manifest (needed for iOS push).
- **Session (F-016):** `SessionManager` (`@/lib/auth`) keeps the access token
  in memory only; the refresh token stays in the API's httpOnly cookie. Page
  load calls `session.restore()`; any 401 triggers one shared refresh and the
  request is retried once (`ApiClient` `refreshSession` option). Components
  read the session with `useSession()`; protected pages wrap content in
  `<RequireAuth>` (redirects to `/login?next=…`, same-site paths only).
- **Routes so far:** `/login`, `/register`, `/verify-email`,
  `/forgot-password`, `/reset-password`, `/pricing`, `/checkout/[code]`,
  `/billing`, `/billing/invoices/[id]` (polls every 10 s until paid),
  `/admin` (dashboard), `/admin/users`, `/admin/symbols`, `/admin/engine`, `/admin/backtests` (+ `/[id]`), `/admin/audit` (`<RequireAuth role="ADMIN">`), `/symbols`, `/signals`,
  `/signals/[id]` (trade ticket), `/settings/alerts`, and (F-039)
  `/accounts` (connect, refresh, remove with a second click, auto-trading
  switch with 2FA code + risk terms), `/risk` (today's daily-loss state +
  settings form on the shared `riskSettingsSchema`), `/trades` (open/pending
  and history, net result added in integer cents, refetch every 15 s),
  `/settings/security` (F-039b: 2FA setup with a QR code drawn in the
  browser by `qrcode`, confirm, disable with password + code).
- Form `setValueAs` helpers live in `@/lib/forms` (`optionalNumber`,
  `optionalText`); they also receive default values, which may be numbers.
- **Shared UI:** `packages/ui` (`@app/ui`): `Button`, `TextField`,
  `CheckboxField`, `SelectField`, `Card`, `Alert`, `Badge`, `Spinner`, `cx`.
  Tailwind scans it via `@source` in `globals.css`.
- **E2E:** Playwright (`apps/web/e2e`, `pnpm --filter @app/web e2e`) runs
  against the production build with the API faked per test (`FakeApi`).

---

## 5. Data model (Prisma, MySQL)

The full, validated schema is in
[`packages/database/prisma/schema.prisma`](../packages/database/prisma/schema.prisma)
(users, sessions, consents, plans, subscriptions, invoices, payment webhooks,
broker accounts, symbols & per-broker maps, candles, engine configs, zones,
signals, risk settings, daily risk state, trades & trade events,
notifications, backtests, app settings, audit log). Simplified overview:

```prisma
model User {
  id String @id @default(cuid())
  email String @unique
  passwordHash String
  role Role @default(CUSTOMER)        // CUSTOMER | ADMIN
  country String?
  twoFactorSecret String?             // encrypted
  telegramChatId String?
  createdAt DateTime @default(now())
  subscriptions Subscription[]
  brokerAccounts BrokerAccount[]
  riskSettings RiskSettings?
  symbols UserSymbol[]
}
model Plan { id String @id @default(cuid()) name String maxSymbols Int maxBrokerAccounts Int priceUsd Decimal @db.Decimal(10,2) intervalDays Int @default(30) isActive Boolean @default(true) }
model Subscription { id String @id @default(cuid()) userId String planId String status SubStatus /* TRIAL|ACTIVE|GRACE|EXPIRED|CANCELLED */ currentPeriodEnd DateTime }
model Invoice { id String @id @default(cuid()) userId String planId String amountUsd Decimal @db.Decimal(10,2) provider String providerInvoiceId String @unique status InvoiceStatus payCurrency String txHash String? paidAt DateTime? }
model BrokerAccount { id String @id @default(cuid()) userId String platform Platform /* MT4|MT5 */ server String login String provider String /* METAAPI */ providerAccountId String accessType AccessType /* READONLY|TRADING */ autoTradeEnabled Boolean @default(false) status String }
model Symbol { id String @id @default(cuid()) name String @unique /* canonical e.g. XAUUSD */ digits Int pipSize Decimal @db.Decimal(12,6) isActive Boolean }
model SymbolMap { id String @id @default(cuid()) symbolId String brokerServer String brokerSymbol String /* e.g. XAUUSDm */ @@unique([symbolId, brokerServer]) }
model UserSymbol { userId String symbolId String @@id([userId, symbolId]) }
model Candle { symbolId String timeframe Timeframe time DateTime open Decimal @db.Decimal(18,6) high Decimal @db.Decimal(18,6) low Decimal @db.Decimal(18,6) close Decimal @db.Decimal(18,6) volume Int @@id([symbolId, timeframe, time]) }
model Signal { id String @id @default(cuid()) symbolId String style Style direction Direction entryLow Decimal entryHigh Decimal entry Decimal sl Decimal tp1 Decimal tpFinal Decimal rr Decimal score Int confluences Json analysisSnapshot Json explanation String? @db.Text status SignalStatus expiresAt DateTime createdAt DateTime @default(now()) }
model RiskSettings { userId String @id riskPercent Decimal @db.Decimal(5,2) dailyLossLimitPct Decimal @db.Decimal(5,2) maxOpenTrades Int styles Json /* which styles to auto-trade */ }
model Trade { id String @id @default(cuid()) userId String brokerAccountId String signalId String? source TradeSource /* AUTO|MANUAL */ brokerOrderId String? lot Decimal entry Decimal sl Decimal tp Decimal status TradeStatus pnl Decimal? openedAt DateTime? closedAt DateTime? @@unique([brokerAccountId, signalId]) /* idempotency */ }
model EngineConfig { id String @id @default(cuid()) style Style version Int params Json isActive Boolean }
model AuditLog { id String @id @default(cuid()) actorId String? action String entity String entityId String meta Json createdAt DateTime @default(now()) }
model PushSubscription { id String @id @default(cuid()) userId String endpoint String @db.Text keys Json }
```

Notes: Decimals for all prices/money (never floats). `Candle` will be the
largest table ⇒ composite PK, only keep M1 for N days; store higher TFs long
term. Move to a time-series store only if needed.

---

## 6. Key flows

**A. Candle close → signal**
1. `MarketDataWorker` streams M1 from the Exness master account via MetaApi,
   upserts `Candle`, `CandleAggregator` closes higher TFs.
2. On each TF close it emits `candle.closed(symbol, tf)` → `AnalysisWorker`
   runs only the style pipelines that use that TF.
3. If `SignalBuilder` passes (≥3 confluences, RR ≥ 3) → `Signal` saved
   (unique per symbol/style/zone to prevent duplicates) → `SignalExplainer`
   adds AI text → `SignalDispatcher`.

**B. Signal → users**
`SignalDispatcher` finds users with an active subscription that includes the
symbol ⇒ WebSocket event + Telegram + Web Push. For users with
`autoTradeEnabled` ⇒ enqueue `ExecutionJob(userId, brokerAccountId, signalId)`.

**C. Auto execution** (`ExecutionWorker`)
1. Lock `(brokerAccountId, signalId)`; check `Trade` unique key (idempotent).
2. `EntitlementService` (subscription active, symbol allowed),
   `DailyLossGuard`, `maxOpenTrades`, spread check.
3. Map symbol with `SymbolMap`; get live price; if price already past entry
   by > tolerance or SL hit ⇒ skip.
4. `PositionSizer` computes lot from user risk %; place pending/market order
   with SL/TP via `IBrokerGateway`.
5. Save `Trade`, audit log, notify.

As built (F-037): customers opt in per broker account with
`PUT /broker-accounts/:id/auto-trading` (6-digit 2FA code + `acceptRisk`;
records an AUTO_TRADING consent and an AUTO_TRADE_ON/OFF audit row; needs a
TRADING + CONNECTED account and a TRIAL/ACTIVE plan; real-money accounts
blocked while `ALLOW_LIVE_TRADING=false`). `SignalDispatcher` schedules one
`execution` job per opted-in account (`executionJobId` =
`execute:<account>:<signal>`) before sending alerts. `AutoTrader` re-checks
everything at run time (account, signal still open, entitlement, plan,
`RiskGate`, live price/spread via `TradePlanner`, lot via `PositionSizer`),
then `OrderPlacer` stores the QUEUED trade (`idempotencyKey`
`auto:<account>:<signal>`, MT clientId = trade id) before sending. A
duplicate key means another run owns the order; an unclear broker answer
leaves the trade FAILED and is never resent. Manual trades
(`/trades`) use the same `TradePlanner` and `OrderPlacer`.

**D. Trade management** (`TradeManager`)
Subscribes to position price updates; at 1:2 ⇒ partial close 50% + SL to
entry; respects lot step rules (see DETECTION_RULES.md §12).

As built (F-038): a scheduled sweep (`trade-management` queue, every
`TRADE_SYNC_INTERVAL_MS`) instead of a price stream. Per account with live
trades it reads positions and pending orders once, then per trade:
PENDING → OPEN when the position appears (`ORDER_FILLED`); pending AUTO
orders whose signal is over are cancelled (manual ones stay); a vanished
order is CANCELLED, or CLOSED if its deals show it filled and closed;
QUEUED/FAILED rows without an order id (1 min to 24 h old) are adopted when
the broker shows our clientId. Open positions go through
`TradeManagementPolicy` (`@app/trading`, pure): TP1 at entry ± 2R from
`initialStopLoss`; once reached (`tp1HitAt`, sticky) close 50% (rounded down
to the lot step, skipped below 2 × min lot) and move the SL to entry +
spread on the tick grid (`breakevenAt`). The partial close is claimed with a
compare-and-set (OPEN → PARTIALLY_CLOSED) before it is sent, so overlapping
sweeps never close twice; a refused close releases the claim, an unclear one
keeps it. A position gone from the terminal is CLOSED from its deals
(`CLOSED_TP/SL/MANUAL` from the deal reason, else by price within 0.1R), and
only that run records the net result in `DailyLossGuard` and sends
TRADE_CLOSED (+ RISK_HALT when it crossed the limit).

**E. Billing**
Pick plan → `BillingService.createInvoice` → NOWPayments invoice URL →
customer pays USDT → IPN webhook (signature verified, idempotent) → invoice
PAID → subscription ACTIVE until `+intervalDays`. `BillingWorker` sends renewal
invoice 3 days before end; after end ⇒ GRACE (e.g. 2 days: signals only, auto
off) ⇒ EXPIRED.

---

## 7. Security

- Broker passwords: never stored; passed straight to MetaApi (RESEARCH.md §3).
- Other secrets (2FA seed, Telegram tokens): AES-256-GCM with key from secret
  manager.
- argon2id passwords, TOTP 2FA (required for admins, optional for users;
  required to enable auto-trading).
- Helmet, CORS allow-list, rate limiting (Redis), zod validation on every
  input, Prisma (parameterised SQL).
- Webhook endpoints verify HMAC signature + idempotency key.
- RBAC: `CUSTOMER`, `ADMIN` (later `SUPPORT`).
- Audit log for login, broker connect, auto-trade toggle, plan changes, admin
  actions. Global **kill switch** in admin to stop all auto-trading instantly.

## 8. Reliability & operations

- Docker Compose for local dev (MySQL, Redis). Production (F-046, see
  `docs/DEPLOYMENT.md`): one multi-stage `Dockerfile` (targets api, worker,
  web, migrate) pushed to GHCR by `.github/workflows/release.yml`;
  `deploy/compose.prod.yml` runs Caddy (automatic HTTPS) + web + api + worker
  + MySQL + Redis + a nightly backup service on one VPS. Scale later by
  running more api/worker containers or moving to managed MySQL/Redis.
- Health checks, structured logs (pino) → log store, metrics + alerts
  (queue lag, failed orders, feed disconnects).
- Workers are idempotent and retry with backoff; dead-letter queue reviewed in
  admin.
- Daily MySQL backups (`deploy/backup`); migrations via the `migrate` image
  (`prisma migrate deploy`) before each release starts.
- Time: everything in **UTC**; "trading day" for daily loss limit = broker
  server day (configurable).

## 9. Testing strategy

- Unit tests (Vitest) for every detector with hand-made candle fixtures.
- Golden tests: real historical charts with owner-approved expected structures.
- Integration tests for API modules (supertest + test MySQL).
- Backtester regression run in CI on a fixed dataset (results must not
  change unexpectedly).
- E2E (Playwright) for signup → pay (sandbox) → connect demo → receive signal.

## 10. Mobile later

API-first (`/api/v1`, OpenAPI spec generated from zod), token auth already
mobile-friendly, `packages/shared` types reused. React Native/Expo can reuse
the `ApiClient` classes.

### Monitoring (F-043)
- Worker queue `monitoring` runs `SystemMonitor` every `MONITOR_INTERVAL_MS`
  (60 s). Checks (pure rules in `SystemChecks`): worker heartbeat (Redis
  `worker:heartbeat`, stale after 3 × `HEARTBEAT_INTERVAL_MS`), queue lag per
  queue (oldest waiting job > `QUEUE_LAG_ALERT_MS`), feed (newest M1 candle of
  any active symbol older than `FEED_STALE_ALERT_MS` while `MarketHours` says
  open: closed Fri 20:00 – Sun 22:00 UTC; skipped without the feed), failed
  orders (≥ `FAILED_ORDERS_ALERT` FAILED/REJECTED trades in
  `FAILED_ORDERS_WINDOW_MS`). A check that throws is reported as failing.
- The report goes to Redis `monitor:report` (core `MonitorStore`, TTL 5
  intervals). A check that starts failing sends `SYSTEM_ALERT` to every active
  admin (in-app + Telegram/push, ignores quiet hours, can't be muted), again
  after `ALERT_COOLDOWN_MS`, and once more on recovery.
