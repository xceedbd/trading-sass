# Feature Tracker

This file drives the development loop (see `CLAUDE.md` → "Development loop").
Claude picks the **first `TODO` feature whose dependencies are all `DONE`**,
builds it, then updates the row here and adds an entry to `docs/TASKS.md`.

**Status values:** `TODO` · `IN_PROGRESS` · `DONE` · `BLOCKED` (reason in Notes) · `NEEDS_OWNER` (decision needed)

Rules:
- Only one feature `IN_PROGRESS` at a time.
- A feature is `DONE` only when its acceptance criteria pass and
  `pnpm lint && pnpm typecheck && pnpm test` are green.
- Never delete rows; add new ones at the end of the right phase with the next ID.

---

## Phase 0 – Foundation

| ID | Feature | Depends on | Status | Acceptance criteria | Notes |
|---|---|---|---|---|---|
| F-001 | Monorepo setup: pnpm workspaces, Turborepo, TS strict, ESLint, Prettier, Vitest, `.editorconfig`, `.env.example` | – | DONE | `pnpm install && pnpm build && pnpm test` pass on empty packages | Scaffolded core, shared, analysis-engine, backtester, broker-gateway (+ database stub). TS pinned to 6.0 for typescript-eslint. |
| F-002 | Docker Compose for MySQL 8 + Redis 7 (dev) | F-001 | DONE | `docker compose up -d` gives working DB & Redis; documented in README | MySQL 8.4 (UTC, utf8mb4, shadow + test DBs), Redis 7.4 (noeviction). Verified healthy; Prisma schema pushes cleanly (27 tables). |
| F-003 | `packages/core`: BaseController, BaseService, BaseRepository, BaseModule, BaseWorker, BaseGateway, AppError family, Config (zod env), Logger (pino + redaction), DI container (tsyringe) | F-001 | DONE | Unit tests for each base class; secrets redacted in logs | Also IEventBus/InMemoryEventBus, IClock (System/Fixed), CircuitBreaker, ModuleRegistry, ITransactionRunner, ApiResponse types. 45 tests. |
| F-004 | `packages/database`: Prisma schema (already drafted), client singleton, first migration, seed (admin user, 3 plans, launch symbols) | F-002 | DONE | `pnpm db:migrate && pnpm db:seed` works | Prisma 7.10 (`prisma-client` generator + MariaDB driver adapter), `DatabaseClient`, `PrismaTransactionRunner`, init migration (27 tables), idempotent `DatabaseSeeder`. Launch symbols & broker-accounts-per-plan are proposed defaults (SPEC §7). |
| F-005 | `packages/shared`: enums, zod DTOs, API response types | F-001 | DONE | Imported by api and web without build errors | Enums (parity-tested vs Prisma), timeframe/style constants, owner rules, error codes, API envelope types (core re-exports them), zod DTOs (auth, risk, symbols, broker connect, signals query, manual trade, plans, checkout). Browser-safe test. Real api/web import checked in F-006/F-008. |
| F-006 | `apps/api` skeleton: Express app, module loader, `/health`, error middleware, request id, helmet, CORS, rate limit, `/api/v1` router, OpenAPI generation | F-003, F-004, F-005 | DONE | `GET /api/v1/health` 200; integration test | `/api/v1/health` (readiness, 503 when a dependency is down) + `/health/live`, `/api/v1/openapi.json` (OpenAPI 3.1 from zod). Helmet, CORS allow-list, Redis-backed rate limit, request id, pino-http, graceful shutdown. Verified against real MySQL + Redis. |
| F-007 | `apps/worker` skeleton: BullMQ connection, queue registry, graceful shutdown | F-003 | DONE | Sample job processed in test | `QUEUE_NAMES`, `QueueProducer` (default retries, idempotent job ids, schedulers), `WorkerRegistry` + `IManagedWorker` in core; `apps/worker` with `WORKER_QUEUES` filter, HeartbeatWorker (sample job, Redis heartbeat key for F-043), graceful shutdown. Real Redis round trip tested. |
| F-008 | `apps/web` skeleton: Next.js App Router, Tailwind, layout, `ApiClient` base class, TanStack Query provider | F-005 | DONE | `pnpm --filter web build` passes; home page renders | Next.js 16 (App Router, Turbopack, standalone output), React 19, Tailwind v4 theme tokens, TanStack Query provider, `ApiClient` base + `HealthApi`, home page with live API status badge. ESLint Next + React hooks rules. Imports `@app/shared` (completes F-005). |
| F-009 | CI (GitHub Actions): install, lint, typecheck, test, build; MySQL service for integration tests | F-001 | DONE | CI green on PR | `.github/workflows/ci.yml`: MySQL 8.4 + Redis 7.4 services, migrate, format/lint/typecheck/test/build. Fixed MySQL 8 auth bug it found. |

## Phase 1 – Accounts, plans, billing

| ID | Feature | Depends on | Status | Acceptance criteria | Notes |
|---|---|---|---|---|---|
| F-010 | Auth module: register, login, refresh rotation, logout, email verify, password reset (argon2id, JWT) | F-006 | DONE | Integration tests for all flows; tokens rotate; reused refresh token revokes session | `modules/auth`; JWT access (15m) + rotating refresh cookie; `AuthGuard` for other modules; emails via `IMailer` (LogMailer until a provider is chosen) |
| F-011 | 2FA (TOTP) enable/verify/disable | F-010 | DONE | Tests; secret encrypted at rest | RFC 6238 `Totp` (no new deps), seed AES-256-GCM via core `SecretBox`, codes single-use (`twoFactorLastStep`). Recovery codes not yet |
| F-012 | Consents & country: ToS/Risk/Privacy versioned consent, country allow-list check | F-010 | DONE | Blocked country cannot subscribe; consents logged | `settings` + `consents` modules; `EligibilityService.assertCanSubscribe` for F-015. Blocked list = `BLOCKED_COUNTRIES` setting (US at launch; SPEC §7 Q2 open) |
| F-013 | Plans module + admin CRUD (price, maxSymbols, maxBrokerAccounts editable) | F-010 | DONE | Admin-only routes guarded; tests | `/plans` public list + admin create/patch/deactivate; prices as decimal strings; plans never deleted |
| F-014 | `IPaymentGateway` + `NowPaymentsGateway` (create invoice, verify IPN HMAC) | F-013 | DONE | Unit tests with recorded payloads; signature check enforced | `@app/payment-gateway`; IPN fixture is doc-shaped (no sandbox key yet): replace with a real sandbox capture when the owner provides a key |
| F-015 | Billing/subscriptions: invoice → IPN → activate; idempotent webhooks; renewal & grace & expiry jobs | F-014, F-007 | DONE | State machine tests for paid/partial/expired/late | `@app/billing` package + API `billing` module + `BillingWorker`. Grace/renewal days in `BILLING` setting (3/2). Plan change while paying = 409 for now. Live payments wait for owner's NOWPayments keys |
| F-016 | Web: auth pages, pricing page, checkout flow, billing page | F-008, F-015 | DONE | E2E: signup → invoice page | New `@app/ui` package; `SessionManager` (token in memory, cookie refresh, 401 retry); Playwright E2E with a faked API (runs in CI). API: `GET /billing/invoices/:id`. Legal document pages and profile/2FA settings pages come later |

## Phase 2 – Market data & analysis engine

| ID | Feature | Depends on | Status | Acceptance criteria | Notes |
|---|---|---|---|---|---|
| F-017 | `packages/broker-gateway`: `IBrokerGateway` interface + `MetaApiGateway` (provision account, candles, ticks stream, account info) | F-003 | DONE | Contract tests with mocked SDK | REST client (not the SDK) on core `BaseGateway`, contract tests against a faked MetaApi built from the REST docs. Ticks = `PollingPriceStream`. Not yet checked against a live account: needs the owner's `METAAPI_TOKEN` (and demo account) |
| F-018 | Symbols module + SymbolMap + admin UI | F-013 | DONE | CRUD tests | API `symbols` module (public active list; admin create/edit/hide; per-broker maps, one per server) + `SymbolsService.specFor` (broker name + lot rules, defaults when unmapped). Admin page `/admin/symbols`. Launch symbol list still to be confirmed by owner (SPEC §7 Q6) |
| F-019 | Market data: backfill history, live M1 ingest from Exness feed account, `CandleAggregator` resampling to all TFs, `candle.closed` events | F-017, F-018, F-007 | DONE | Resampling unit tests (M1→M2…MN1) match broker candles | @app/market-data + MarketDataWorker; live run needs owner METAAPI_TOKEN + feed account and server offset |
| F-020 | Engine: SwingDetector + StructureAnalyzer (BOS, CHoCH, protected/targeted, internal vs external, staircase, bias vote) | F-005 | DONE | Fixture tests per rule in DETECTION_RULES §1–2 | Integer-point prices, no-repaint prefix tests; Day/Scalp bias weights proposed, owner to confirm |
| F-021 | Engine: ZoneDetector (pivot single/multi, range, internal range, FVG, decisional/extreme, breaker/flip, validity, score) | F-020 | DONE | Fixture tests §3, §9 | Ranges/sweeps are optional inputs until F-022/F-023 |
| F-022 | Engine: LiquidityDetector (EQH/EQL, trendline, sweep/purge) | F-020 | DONE | Fixture tests §4–5 | Swing/equal/trendline pools, sweep vs taken, liquidity map; curved liquidity & inducement split to F-022b |
| F-022b | Engine: curved liquidity + inducement | F-022 | NEEDS_OWNER | Fixture tests §4–5 | Needs owner definitions (DETECTION_RULES §4–5 proposals; SPEC §7) |
| F-023 | Engine: RangeDetector (significant range, premium/discount, deviation) + BollingerRangeDetector | F-020 | DONE | Fixture tests §6–7 | Fixed bounds at formation; touch tolerance 0.1 ATR proposed; BB regime judged on the bar before the spike |
| F-024 | Engine: OrderFlowStateMachine (RIMC, fractal, internal) | F-021, F-023 | DONE | Fixture tests §8 | RIMC cycles + FractalOrderFlow; internal = same machine on internal structure; countertrend split to F-024b |
| F-024b | Engine: advanced / countertrend order flow | F-024 | NEEDS_OWNER | Fixture tests §8 | Needs owner definition (DETECTION_RULES §8 proposal) |
| F-025 | Engine: WyckoffDetector (accumulation/distribution approximation) | F-023 | NEEDS_OWNER | Fixture tests §10 | NEEDS_OWNER definitions; proposal + question in TASKS.md (2026-12-09) |
| F-026 | Engine: ConfluenceScorer, ScenarioBuilder, RiskRewardCalculator, SignalBuilder, StylePipelines (Scalp/Day/Swing) with versioned EngineConfig | F-021..F-024 | DONE | ≥3 confluences & RR≥3 enforced; golden tests | `StylePipeline.for(config).run()`; Wyckoff/inducement confluences added with F-025/F-022b |
| F-027 | Backtester package + admin backtest runs | F-026, F-019 | DONE | Same engine classes; metrics stored in BacktestRun | Pure `BacktestRunner` (replay, trade simulation, metrics); persistence + admin runs split to F-027b |
| F-027b | Backtest runs: `backtest` queue + BacktestWorker (load candles, run, store BacktestRun/BacktestTrade), admin API to start/list/view runs | F-027, F-019 | DONE | Run stored with metrics + trades; idempotent job id per run | `/admin/backtests`; worker queue `backtest`; UI in F-041 |

## Phase 3 – Signals & notifications

| ID | Feature | Depends on | Status | Acceptance criteria | Notes |
|---|---|---|---|---|---|
| F-028 | AnalysisWorker + signal persistence (dedupe, expiry, lifecycle tracking from price) | F-019, F-026 | DONE | Duplicate candle close never creates duplicate signal | Runs each style at its finest entry-TF close (SCALP M1, DAY M5, SWING H1), 300-bar window; M1 closes drive `SignalLifecycle` |
| F-029 | `ILlmClient` + `ClaudeClient` + SignalExplainer (grounded, price check) | F-028 | DONE | Explanation never contains a price not in the signal JSON | Pkg `@app/llm`; worker queue `explanation` (off until owner sets ANTHROPIC_API_KEY); `PriceGuard` rejects any number not in the signal |
| F-030 | User symbols selection with plan limit; EntitlementService | F-015, F-018 | DONE | Cannot exceed plan limit; downgrade flow | `@app/billing` `EntitlementService` (also `entitledUsers(symbol, style)` for F-032); API `GET/PUT /me/symbols`; web `/symbols` (My pairs). Over limit after a downgrade ⇒ oldest picks keep signals until the user saves a selection that fits |
| F-031 | Notifications: `INotificationChannel`, TelegramChannel (deep link), WebPushChannel (VAPID), preferences, quiet hours, queue + rate limit | F-007, F-010 | DONE | Tests with mocked transports | Pkg `@app/notifications` (`Notifier`, `NotificationSender`, `NotificationPolicy`, `QuietHours`); worker queue `notifications` (25/s limiter); API `/notifications/*` incl. Telegram webhook. Live check pending owner bot token + VAPID keys |
| F-031b | Web: alert settings page (preferences, quiet hours, Connect Telegram button) + service worker / push subscribe | F-031, F-016 | DONE | E2E: settings saved; push subscribe posts the subscription | `/settings/alerts`, `NotificationsApi`, `PushRegistrar`, `public/sw.js`; E2E fakes PushManager (headless Chromium has no push service) |
| F-032 | SignalDispatcher (WebSocket + Telegram + push to entitled users) | F-028, F-030, F-031 | DONE | Only entitled users receive | Worker queue `signal-dispatch` (`dispatch:<signalId>`) → `Notifier` per entitled user + Redis `live:events`; API Socket.IO at `/api/v1/live` (access token in `auth.token`, room per user). Auto-trade enqueue left to F-037 |
| F-033 | Web: dashboard, signals list, signal detail with Lightweight Charts overlays + AI explanation, stats | F-032, F-008 | DONE | E2E: signal appears live | API `/signals` (list, stats, detail, candles; plan-scoped, 404 outside it); web `/signals` (stats, list, live via `LiveClient`) + `/signals/[id]` (chart levels, confluences, explanation); login lands on `/signals` |

## Phase 4 – Trading

| ID | Feature | Depends on | Status | Acceptance criteria | Notes |
|---|---|---|---|---|---|
| F-034 | Broker accounts module: connect (provision via MetaApi, password never stored), status sync, remove | F-017, F-010 | DONE | Test asserts no password persisted/logged | API `/broker-accounts` (list, connect 201/202, `/:id/refresh`, delete); plan `maxBrokerAccounts`; access type from `tradeAllowed`. Open positions + periodic worker sync left for F-039; live check pending owner METAAPI_TOKEN |
| F-035 | Risk settings + PositionSizer + DailyLossGuard + kill switch | F-034 | DONE | Lot math unit tests incl. lot step & min lot | pkg @app/trading (PositionSizer, DailyLossGuard, KillSwitch, RiskGate); API /risk + admin /risk/kill-switch; web risk page in F-039 |
| F-036 | Manual trade from signal (pre-filled, editable) | F-035, F-033 | DONE | Demo account E2E | API `/trades` (preview, place idempotent, list, get); gateway `getSymbolSpec`/`placeOrder`; web ticket on the signal page (E2E with faked API). `ALLOW_LIVE_TRADING=false` ⇒ demo accounts only. Live demo-account run pending owner METAAPI_TOKEN |
| F-037 | Auto-trading: opt-in consent + 2FA, ExecutionWorker (locks, idempotency, live price re-check, spread check) | F-035, F-032, F-011 | DONE | Never double-orders under retries (test) | API `PUT /broker-accounts/:id/auto-trading` (2FA code + risk consent, plan TRIAL/ACTIVE, audit); worker queue `execution` (`execute:<acc>:<sig>`) fed by SignalDispatcher; `@app/trading` OrderPlacer/TradePlanner/TradeStore shared with manual trades. Off unless METAAPI_TOKEN; web toggle in F-039 |
| F-038 | TradeManager: 50% at 1:2, SL to entry, sync closes, TradeEvents | F-037 | DONE | Simulated price path tests | Worker queue `trade-management` sweep every `TRADE_SYNC_INTERVAL_MS` (10s): fills, 50% at 1:2 + SL to entry + spread (`TradeManagementPolicy`), closes from deals → daily loss + TRADE_CLOSED/RISK_HALT alerts, cancels auto orders of finished signals, adopts unconfirmed orders. Gateway: positions/orders/deals/modify/partial/cancel. Polling, not streaming |
| F-039 | Web: broker accounts, risk settings, trades & history pages | F-034..F-038 | DONE | E2E | `/accounts` (connect incl. 202 retry, refresh, remove, auto-trading switch with 2FA + risk terms), `/risk`, `/trades`; header links; `TradeDto` gains closePrice/commission/swap/breakevenAt. 5 E2E + unit tests |
| F-039b | Web: security settings (2FA set up with QR/secret, confirm, disable) | F-011, F-016 | DONE | E2E | `/settings/security`: setup (QR drawn in the browser with `qrcode`, grouped key), confirm, disable with password + code; `/accounts` links here when 2FA is off; header link. 2 E2E |

## Phase 5 – Admin, hardening, launch

| ID | Feature | Depends on | Status | Acceptance criteria | Notes |
|---|---|---|---|---|---|
| F-040 | Admin dashboard (users, MRR, subs, signals, trades, failed jobs), user management | F-015, F-028 | DONE | Admin-only | API `/admin/overview`, `/admin/users` (search, detail, suspend/reactivate, audited), `/admin/queues/:queue/failed` via core `IQueueMonitor`; web `/admin`, `/admin/users` |
| F-041 | Admin engine config editor (versioned) + backtest UI | F-027 | DONE | | API `/admin/engine-configs` (list, defaults, new immutable resolved version, activate; audited); web `/admin/engine`, `/admin/backtests`, `/admin/backtests/[id]` |
| F-042 | Audit log everywhere sensitive + viewer | F-010 | DONE | | `AuditService.record` (module `audit`; IP from `RequestContext`); actions in shared `AUDIT_ACTIONS`; API `/admin/audit-logs`; web `/admin/audit` |
| F-043 | Observability: metrics, health checks, alerting on queue lag/feed disconnect/failed orders | F-007 | DONE | | Worker queue `monitoring` (`SystemMonitor`, every MONITOR_INTERVAL_MS) → Redis `monitor:report` + SYSTEM_ALERT to admins; API `/monitoring/status` (admin), `/monitoring/metrics` (Prometheus, METRICS_TOKEN); dashboard System health |
| F-044 | Security review (OWASP checklist, dependency audit, secrets) | all | DONE | Report in docs | docs/SECURITY_REVIEW.md; ws/effect overrides, CI audit, credential limit on broker/auto-trading, web headers; open: per-account login lockout, nonce CSP |
| F-045 | Legal pages (Terms, Risk, Privacy) + geo-blocking enforcement | F-012 | NEEDS_OWNER | | NEEDS_OWNER: lawyer-approved texts + target/blocked countries (question in TASKS.md 2026-12-10) |
| F-046 | Production deployment (Docker images, CI/CD, backups, domains, SSL) | all | DONE | | Dockerfile (api/worker/web/migrate), deploy/compose.prod.yml + Caddy HTTPS, nightly backups, release workflow to GHCR; server, domains, secrets = owner steps in docs/DEPLOYMENT.md |
| F-047 | Forward test on demo for ≥ 4 weeks; go-live checklist | F-038 | TODO | Stats reviewed by owner | |
