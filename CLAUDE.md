# CLAUDE.md – Trading SaaS

Instructions for Claude Code working in this repository. Read this file fully
at the start of every session.

## 1. What we are building
A multi-tenant SaaS that analyses charts with the owner's SMC/Wyckoff
framework, publishes signals (entry zone, entry, SL, TP) for scalp/day/swing,
and lets customers trade manually or automatically on their own MT4/MT5
accounts. Paid monthly in USDT. Alerts via Telegram + browser push.

Read before coding (in this order):
1. `docs/SPEC.md` – what the product must do
2. `docs/ARCHITECTURE.md` – how it is structured
3. `docs/DETECTION_RULES.md` – analysis engine rules (source of truth for the engine)
4. `docs/RESEARCH.md` – external services, risks, constraints
5. `docs/FEATURES.md` – the feature tracker (what to build next)
6. `docs/TASKS.md` – the task log (what was done, decisions)

## 2. Tech stack (fixed by owner – do not change without asking)
- **Frontend:** Next.js (App Router) + TypeScript + Tailwind CSS. TanStack
  Query, react-hook-form + zod, Socket.IO client, TradingView Lightweight Charts.
- **Backend:** Node.js (LTS) + Express + TypeScript + Prisma + **MySQL 8**.
- **Workers/queues:** BullMQ + Redis.
- **DI:** tsyringe. **Validation:** zod. **Logging:** pino. **Tests:** Vitest,
  supertest, Playwright.
- **Monorepo:** pnpm workspaces + Turborepo.
- **External:** MetaApi.cloud (brokers + feed), NOWPayments (USDT), Telegram
  Bot API, Web Push (VAPID), Anthropic Claude API (signal explanations).

## 3. Repository layout
```
apps/web        Next.js frontend
apps/api        Express REST + WebSocket
apps/worker     BullMQ workers
packages/core           base classes, errors, config, logger, DI
packages/database       Prisma schema, client, migrations, seed
packages/shared         DTOs, zod schemas, enums (shared web/api)
packages/analysis-engine pure TS detectors & signal builder (NO I/O)
packages/backtester     replays candles through analysis-engine
packages/broker-gateway IBrokerGateway + MetaApiGateway
packages/payment-gateway NowPaymentsGateway (IPaymentGateway is in core)
packages/llm            ClaudeClient (ILlmClient is in core), SignalExplainer + PriceGuard
packages/notifications  Telegram/WebPush channels (INotificationChannel in core), Notifier, sender, quiet hours
packages/billing        billing domain shared by api + worker (invoices, IPN, sweeps)
packages/market-data    candles: backfill, live M1 ingest, resampling, candle.closed events
packages/trading        risk (PositionSizer, DailyLossGuard, KillSwitch, RiskGate), orders (TradePlanner, OrderPlacer, TradeStore), TradeManagementPolicy (1:2 rule) for api + worker
packages/ui             shared React components
docs/                   spec, architecture, rules, tracker, task log
```

## 4. Engineering rules (class-based modular architecture)
1. **Every backend feature is a module** in `apps/api/src/modules/<name>/`
   with: `<name>.module.ts`, `.controller.ts`, `.service.ts`,
   `.repository.ts`, `.routes.ts`, `dto/`, `__tests__/`.
2. **Extend the base classes** from `packages/core` (`BaseController`,
   `BaseService`, `BaseRepository<T>`, `BaseWorker<T>`, `BaseGateway`). Do not
   duplicate what a base class already does; if two modules need the same
   thing, move it into a base class or a shared service.
3. **Depend on interfaces, not vendors.** External services are behind
   interfaces (`IBrokerGateway`, `IPaymentGateway`, `INotificationChannel`,
   `ILlmClient`, `IEventBus`) registered in the DI container.
4. Controllers: HTTP only (parse, call service, respond). Services: business
   rules. Repositories: Prisma only. No Prisma calls outside repositories.
5. **analysis-engine is pure:** no DB, network, clock (`Date.now`) or random.
   Each detector is a class implementing `IDetector<I, O>`, configured by
   params from `EngineConfig`. Same code is used live and in backtests.
   Engine prices are integer points via `PriceScale` (exact, no floats);
   detectors must not repaint (add a prefix test for each new detector).
6. Validate every external input with zod. Throw `AppError` subclasses, never
   raw strings.
7. Money & prices: `Prisma.Decimal` / decimal.js — **never** JS floats for
   prices, lots or money math. Round lots **down** to `lotStep`.
8. Time: store UTC. Never rely on server local time.
9. **Security:** never store or log broker passwords (send straight to
   MetaApi). Secrets only from env/secret manager. Redact secrets in logs.
   Webhooks: verify signature + idempotency.
10. **Idempotency:** any job that places orders or changes billing must be safe
    to retry (unique keys: `Trade.idempotencyKey`, `PaymentWebhook.idempotencyKey`,
    `Signal.dedupeKey`).
11. TypeScript `strict`, no `any` (use `unknown` + zod). Files ≤ ~300 lines;
    split classes when larger.
12. Names: classes `PascalCase`, files `kebab-case`, DB tables `snake_case`
    (via `@@map`).
13. API modules: add the module class to `apps/api/src/modules/index.ts`,
    document each route in `<name>.docs.ts` (served at `/api/v1/openapi.json`),
    and annotate nothing for declarations (apps build with `declaration: false`).
    Tests build the app with `buildTestApp()` from `src/__tests__/test-app.ts`
    (pass `prisma`/`mailer`/`clock` for DB flows). Protect routes with
    `guard.authenticate` (resolve `AuthGuard` from `modules/auth`), then
    `AuthGuard.requireRole(...)`; read the caller with `AuthGuard.context(res)`.
    Email goes through `IMailer` (`TOKENS.Mailer`), never a provider SDK.
    Secrets stored in the DB (TOTP seeds, bot tokens) are encrypted with core
    `SecretBox` (resolve it from the container; key = `ENCRYPTION_KEY`).
    Admin-editable settings (`app_settings`) are read only through
    `SettingsService` (typed, zod-checked, with defaults).
    Routes that check a password or a 2FA code add
    `RateLimiterFactory.credentials(container)` (one shared strict limit).
    Sensitive actions (security, money, trading, admin changes) call
    `AuditService.record(...)` (`modules/audit/audit.service.js`; add the
    action to shared `AUDIT_ACTIONS`); never put secrets in `meta`.
14. Frontend: API access only through `ApiClient` subclasses in
    `apps/web/src/lib/api/` (instances in `api` from `@/lib/api`); server
    state via TanStack Query; reusable UI in `packages/ui`; Tailwind only
    (theme tokens in `src/app/globals.css`, no other CSS frameworks).
    `next-env.d.ts` is generated (`next typegen` runs in `typecheck`).
    Session: `session` from `@/lib/api` (token in memory only), `useSession()`,
    `<RequireAuth>` for signed-in pages. Forms: react-hook-form + the shared
    zod schemas from `@app/shared`. Show API errors with `errorMessage()`.
15. Workers: one `BaseWorker` subclass per queue (names in core
    `QUEUE_NAMES`), registered in `apps/worker/src/jobs/index.ts`. Producers
    use `QueueProducer` with a deterministic `jobId` for anything that must
    not run twice. API services enqueue through `IJobQueue`
    (`TOKENS.JobQueue`; `RecordingJobQueue` in tests), never BullMQ directly;
    share job names/ids with the worker via core (e.g. `backtestJobId`). New env vars used by tests must be added to the `test`
    task `env` list in `turbo.json`, or Turbo hides them.
16. Database changes: edit `packages/database/prisma/schema.prisma`, then
    `pnpm db:migrate --name <change>`; never edit an applied migration.
    Prisma 7: connection URLs live in `packages/database/prisma.config.ts`,
    the client needs the MariaDB adapter (`DatabaseClient.create`), and the
    generated client (`src/generated`, git-ignored) comes from `db:generate`.
    Never run `prisma migrate reset` (destructive; Prisma blocks it for agents).

## 5. Commands
```
pnpm install
pnpm services:up              # MySQL + Redis (docker compose up -d --wait)
pnpm db:migrate               # prisma migrate dev (add --name <change>)
pnpm db:seed                  # idempotent; prints one-time admin password
pnpm db:generate | db:deploy | db:studio
TEST_DATABASE_URL=mysql://trading:trading@127.0.0.1:3306/trading_sass_test TEST_REDIS_URL=redis://127.0.0.1:6379/1 pnpm test   # incl. DB/Redis integration tests
pnpm dev                      # all apps (turbo)
pnpm --filter @app/api dev    # API on :4000 (tsx watch, reads root .env)
pnpm --filter @app/worker dev # BullMQ workers (WORKER_QUEUES selects queues)
pnpm --filter @app/web dev    # Next.js on :3000 (NEXT_PUBLIC_API_URL)
pnpm lint && pnpm typecheck && pnpm test
pnpm format            # prettier --write (format:check in CI)
pnpm --filter @app/analysis-engine test
pnpm --filter @app/web build && pnpm --filter @app/web e2e   # Playwright, API faked
docker build --target api|worker|web|migrate -t trading-sass-<t> .   # production images
```
Production: `deploy/compose.prod.yml` + `docs/DEPLOYMENT.md` (F-046).
(Node ≥ 22.12, pnpm 10 via corepack. TypeScript pinned to ~6.0 until
typescript-eslint supports TS 7. Created in F-001/F-004; keep this list in sync with `package.json`.)

## 6. Development loop (run this every session, repeat until done)

The project is built feature by feature from `docs/FEATURES.md`. One loop
iteration = one feature. Use `/next-feature` (in `.claude/commands/`) to run
an iteration.

**Loop iteration:**
1. **Sync:** `git checkout main && git pull`. Read `docs/FEATURES.md` and the
   latest entries of `docs/TASKS.md`.
2. **Pick:** the first row with status `TODO` whose `Depends on` are all
   `DONE`. If a row is `IN_PROGRESS` (from an interrupted run), continue it
   first. If none is available, stop and report what is blocking.
3. **Check owner decisions:** if the feature's Notes say `NEEDS_OWNER` and the
   decision isn't recorded in `docs/TASKS.md`/`docs/SPEC.md`, set the row to
   `NEEDS_OWNER`, write the exact question in TASKS.md, and go back to step 2
   for the next available feature.
4. **Start:** set the row to `IN_PROGRESS`; create branch
   `feat/<id>-<slug>` (e.g. `feat/F-010-auth`).
5. **Plan:** list the classes/files to create, reusing base classes and
   existing services. Re-read the relevant doc sections.
6. **Build with tests:** write tests alongside code (engine detectors: fixture
   tests for each rule). Keep commits small and meaningful.
7. **Verify:** `pnpm lint && pnpm typecheck && pnpm test` (and `pnpm build`
   for web/api changes). Fix until green. If a failure can't be fixed in this
   iteration, mark the row `BLOCKED` with the reason.
8. **Record:**
   - Update the row in `docs/FEATURES.md` → `DONE` (or `BLOCKED`/`NEEDS_OWNER`)
     with a short note.
   - Add an entry to the top of `docs/TASKS.md` using its template.
   - Update `docs/ARCHITECTURE.md` / `SPEC.md` / this file if anything
     changed (new command, new convention, design change).
9. **Ship:** commit, push, open a PR titled `<ID>: <feature>` with the
   acceptance criteria as a checklist. Do not merge to `main` yourself unless
   the owner has said so.
10. **Repeat:** go to step 1 for the next feature, until no feature is
    available or the session must stop. Always leave the tracker accurate
    before stopping.

**Stop conditions:** all rows `DONE`; only `BLOCKED`/`NEEDS_OWNER` rows
remain; CI broken on `main`; any step needing real money, production
credentials or a legal decision.

## 7. Never do
- Place orders on **live** (real-money) accounts during development — demo only.
- Commit `.env`, API keys, broker credentials, or customer data.
- Change the tech stack, the signal rules (≥3 confluences, RR ≥ 1:3) or trade
  management rule (50% at 1:2, SL to entry) without the owner's approval.
- Skip, delete or weaken tests to make CI green.
- Put business logic in controllers or Prisma calls outside repositories.
