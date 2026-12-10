# Task Log

Every task (feature, fix, research, doc) gets an entry here, newest at the top.
Claude adds an entry at the end of every loop iteration (see `CLAUDE.md`).

Template:

```
## YYYY-MM-DD · <Feature ID or T-xxx> · <short title>
- Status: DONE | PARTIAL | BLOCKED
- What changed: <files/modules, 1–5 bullets>
- Tests: <what was added/run, result>
- Decisions: <any choice made and why>
- Follow-ups / open questions: <for owner or next iteration>
- PR / commit: <link or hash>
```

---

## 2026-12-10 · F-046 · Production deployment
- Status: DONE (code); go-live steps are owner actions
- What changed: root `Dockerfile` (targets api, worker, web, migrate; non-root;
  `pnpm deploy --legacy` trees; Next standalone; optional `--secret id=ca`
  for TLS-inspecting proxies), `.dockerignore`; `deploy/compose.prod.yml`
  (project `trading-sass-prod`: Caddy, web, api, worker, migrate profile,
  MySQL, Redis with password, backup), `deploy/Caddyfile`,
  `deploy/.env.production.example`, `deploy/backup/{backup,backup-loop,restore}.sh`;
  `.github/workflows/release.yml` (GHCR images on main, build-only on PRs,
  optional SSH deploy when `DEPLOY_HOST` is set); `docs/DEPLOYMENT.md`.
- Tests: built all four images; full stack run locally with `.localhost`
  domains: migrate + seed on a fresh DB, admin login over HTTPS (Secure,
  SameSite=Strict cookie), web headers, worker jobs, backup dump. Repo
  lint/typecheck/test unchanged.
- Decisions: one VPS + Docker Compose + Caddy recommended (owner asked on a
  decision card 2026-12-10); no tini/apt in images (Compose `init: true`);
  migrations run as a one-off `migrate` container before `up -d`; plain
  `docker buildx` in CI instead of third-party actions.
- Follow-ups: owner picks host + domains, sets GitHub variable
  `NEXT_PUBLIC_API_URL`, fills `deploy/.env`; off-server copy of backups.
- PR / commit: see PR "F-046: Production deployment"

## 2026-12-10 · F-045 · Legal pages + geo-blocking (NEEDS_OWNER)
- Status: BLOCKED on owner
- Questions: (1) Please provide lawyer-approved Terms of Service, Risk
  Disclosure and Privacy Policy texts. (2) Which country is the company
  registered in, and which countries must be blocked from signing up or
  trading (SPEC §7 Q2)?
- PR / commit: none

## 2026-12-10 · F-044 · Security review
- Status: DONE
- What changed: report `docs/SECURITY_REVIEW.md` (OWASP Top 10 checklist,
  findings S-1..S-9); root `pnpm.overrides` for `ws` and `effect` (2 high
  advisories); CI step `pnpm audit --audit-level=high`;
  `RateLimiterFactory.credentials()` shared by auth routes and now
  `POST /broker-accounts` + `PUT /broker-accounts/:id/auto-trading`; security
  headers in `apps/web/next.config.ts`.
- Tests: API `credential-limit.test.ts` (2); E2E security headers (1). Full
  suite, build and E2E green.
- Decisions: one credential limiter per app (same counter for login, 2FA,
  broker password, auto-trading code); no strict script CSP yet (needs Next
  nonces, do at deploy); 15-min stateless access tokens accepted for launch.
- Follow-ups: per-email login lockout (S-7) and nonce CSP (S-8) before launch;
  optional token revocation list (S-6).
- PR / commit: see PR "F-044: Security review"

## 2026-12-10 · F-043 · Observability: health, metrics, alerts
- Status: DONE
- What changed: core `MonitorStore`/`MonitorReport`/`HEARTBEAT_KEY`,
  `MarketHours`, `QUEUE_NAMES.MONITORING`, `QueueCounts.oldestWaitingMs`;
  notifications type `SYSTEM_ALERT`; worker `jobs/monitoring`
  (`SystemChecks`, `SystemMonitor`, `MonitoringRepository`,
  `MonitoringWorker`, wiring, scheduled in `main.ts`) + env vars
  (MONITOR_INTERVAL_MS, QUEUE_LAG_ALERT_MS, FEED_STALE_ALERT_MS,
  FAILED_ORDERS_ALERT, FAILED_ORDERS_WINDOW_MS, ALERT_COOLDOWN_MS); API module
  `monitoring` (`/monitoring/status`, `/monitoring/metrics` with
  METRICS_TOKEN); web dashboard "System health".
- Tests: notifications 1; worker 10 (market hours, each check, report stored,
  alert/cooldown/recovery, a throwing check, repository on MySQL); API 6
  (metrics off/401/200 content, status admin-only, dead worker + stopped
  monitor, no Redis). Full suite, build, 30 E2E green.
- Decisions: Prometheus text written by hand (no new dependency); alerts reuse
  the Notifier so admins get them on their own Telegram/push; weekend feed
  silence is not an alert; the API checks heartbeat/report age itself so a
  dead worker shows even though the worker writes the report.
- Follow-ups: hook a real Prometheus/Grafana or uptime service at deploy time
  (F-046); tune thresholds after the demo forward test (F-047).
- PR / commit: see PR "F-043: Observability"

## 2026-12-10 · F-042 · Audit log everywhere sensitive + viewer
- Status: DONE
- What changed: API module `audit` (`AuditService.record`, `AuditRepository`,
  `GET /admin/audit-logs`), `RequestContext` middleware (caller IP for
  services); shared `AUDIT_ACTIONS`, `auditLogQuerySchema`, `AuditLogDto`;
  audit records added to sign-in, password reset, 2FA on/off, broker
  connect/remove, risk settings, manual trade placement, kill switch, plan
  create/update/deactivate, symbol create/update/hide/map save/map remove,
  invoice mark-paid, backtest start (suspend, engine configs and auto trading
  already wrote theirs in a transaction); web `/admin/audit` with action and
  actor filters and a details toggle; CLAUDE.md rule added.
- Tests: API 6 (admin-only, LOGIN with IP + user agent and no password, risk
  change filtered by actor id/entity/date, failed write doesn't throw, bad
  filter 400); E2E 2. Full suite, build and 30 E2E green.
- Decisions: recording is best-effort (the action already happened; a failed
  write is logged as an error); failed sign-ins are not audited (rate limiting
  covers them and they would flood the log); auto-trade worker actions
  (orders, partial closes) are in `trade_events`, not the audit log.
- Follow-ups: retention/archiving policy for audit rows (owner/legal).
- PR / commit: see PR "F-042: Audit log + viewer"

## 2026-12-10 · F-041 · Engine settings editor + backtest pages
- Status: DONE
- What changed: `EngineConfig.toParams()` (+ `EngineParams` type) in
  analysis-engine; shared `EngineConfigDto`, create/list schemas, and
  `BacktestRunDto`/`BacktestTradeDto` moved from the API to shared; API module
  `engine-configs` (API now depends on `@app/analysis-engine`); web
  `EngineApi`, pages `/admin/engine` (versions per style, view settings, copy
  to a new version in a JSON editor, activate with a second click),
  `/admin/backtests` (start form, runs list polling while queued/running),
  `/admin/backtests/[id]` (metrics + trades); admin nav gained Engine and
  Backtests.
- Tests: engine 1 (toParams round trip); API 6 (admin-only, defaults keep the
  floors, save resolved version + activate leaves one active + audit, floors /
  bias weights / unknown group refused, 404); E2E 2. Full suite, build and 28
  E2E green.
- Decisions: versions are immutable and stored fully resolved; activation
  re-checks the stored params with the current engine; the editor is raw JSON
  (every value is still checked server-side by the same parser live analysis
  uses); API tests only activate SCALP so other suites reading the DAY config
  are unaffected.
- Follow-ups: per-field form editor if the owner prefers it to JSON; compare
  two backtest runs side by side.
- PR / commit: see PR "F-041: Engine config editor + backtest UI"

## 2026-12-10 · F-040 · Admin dashboard + user management
- Status: DONE
- What changed: core `IQueueMonitor` (`BullQueueMonitor`, `StaticQueueMonitor`,
  `TOKENS.QueueMonitor`); shared admin DTOs/schemas; API module `admin`
  (`/admin/overview`, `/admin/users`, `/admin/users/:id`,
  `PUT /admin/users/:id/status`, `/admin/queues/:queue/failed`);
  `buildTestApp({ queueMonitor })`; web `AdminApi`, pages `/admin`
  (dashboard) and `/admin/users` (search, suspend/reactivate with reason),
  `AdminNav` on the admin pages, header "Admin" now opens `/admin`.
- Tests: API 8 (admin-only, overview MRR, search/detail, suspend revokes
  sessions + stops auto trading + audit row + idempotent, reactivate, not self
  or another admin, failed jobs, `/admin/backtests` still reachable); E2E 3
  (dashboard + failed jobs, suspend/reactivate, customer refused). Full suite,
  build and 26 E2E green.
- Decisions: MRR counts ACTIVE subscriptions only (TRIAL/GRACE excluded);
  "today" is the UTC day; suspending does not close open positions (they stay
  with the broker, the trade manager keeps syncing them); an already-issued
  access token works until it expires (≤ JWT_ACCESS_TTL) but refresh and login
  are refused; failed-job listings never include job data.
- Follow-ups: audit log viewer and BANNED/delete flows not built (no tracker
  row asked for them); engine config editor + backtest UI is F-041.
- PR / commit: see PR "F-040: Admin dashboard"

## 2026-12-09 · F-039b · Web: security settings (2FA)
- Status: DONE
- What changed: `AuthApi` `setupTwoFactor`, `enableTwoFactor`,
  `disableTwoFactor`; page `/settings/security` (`TwoFactorCard`,
  `SetupTwoFactor`, `DisableTwoFactor`), `lib/auth/two-factor.ts`
  (`groupSecret`); `AutoTradingPanel` links to it while 2FA is off; header
  link; web dependency `qrcode` (+ `@types/qrcode`).
- Tests: unit 1 (`groupSecret`); E2E 2 (set up with a wrong then a right
  code, which unlocks the auto-trading switch; turning off needs password +
  code). Full E2E suite 23 green.
- Decisions: the QR code is drawn in the browser from the `otpauth://` URL
  so the secret never goes to a third-party QR service; the session user is
  updated from the API answer, so the rest of the app sees the change at once.
- Follow-ups: recovery codes (not in the API yet, F-011 note).
- PR / commit: see PR "F-039b: Web security settings (2FA)"

## 2026-12-09 · F-039 · Web: broker accounts, risk settings, trades
- Status: DONE
- What changed: web `BrokerAccountsApi` (connect, refresh, auto trading,
  remove), new `RiskApi`; pages `/accounts` (`AccountCard`,
  `AutoTradingPanel`, `ConnectForm`), `/risk` (today card + `RiskForm`),
  `/trades` (`TradesView`), `lib/trades/trade-status.ts`; header links;
  shared `TradeDto` + API mapper/docs add `commission`, `swap`,
  `closePrice`, `breakevenAt`; E2E `FakeAccounts`.
- Tests: web unit 2 (status labels, exact net result); E2E 5 (connect with
  the broker-detection retry, auto trading needs terms + valid 2FA then turns
  off, remove asks twice, risk validation + save body, trades split with
  exact results). Full suite, lint, typecheck, build green.
- Decisions: the connect form keeps the details (password in memory only)
  when the API answers "still detecting" so the customer can resend them;
  remove uses an in-page second click, not a browser dialog; the net result
  is added in integer cents (no floats); view-only accounts show why auto
  trading isn't offered. There is no 2FA setup page yet, so a customer
  without 2FA sees the API's "set up two-factor first" message.
- Follow-ups: a security settings page for 2FA setup (auth API exists since
  F-011); live trade updates over the socket instead of 15 s refetch.
- PR / commit: see PR "F-039: Web trading pages"

## 2026-12-09 · F-038 · TradeManager (50% at 1:2, SL to entry, close sync)
- Status: DONE (live demo-account run pending owner METAAPI_TOKEN; web pages in F-039)
- What changed: `IBrokerGateway` `getPositions`, `getOrders`,
  `getDealsByPosition`, `modifyPosition`, `closePositionPartially` (never
  retried), `cancelOrder` (MetaApi: `MetaApiTerminal`, region lookup moved
  to `MetaApiRegions`); `@app/trading` `TradeManagementPolicy`; migration
  `trade_management` (Trade `initialStopLoss`, `tp1HitAt`, `breakevenAt`;
  `TradeStore` fills `initialStopLoss`); worker `trade-management` queue
  (`TradeManager`, `PositionManager`, `TradeCloser`, repository, wiring),
  env `TRADE_SYNC_INTERVAL_MS`.
- Tests: gateway 4 (positions/orders, deals, action bodies, refusal + no
  retry); trading 9 (policy incl. simulated price paths, sell side, small
  lot, lot step, no SL backwards); worker 10 with MySQL + simulated broker
  (price path, two sweeps at once = one close, refused close retried, small
  lot SL only, SL close → daily loss halt + alerts once, wait for exit deal,
  fill, stale auto order cancelled / manual kept, vanished order, adoption).
- Decisions: polling sweep (10 s) rather than a price stream for now; the
  1:2 rule is decided from the broker's live state each sweep (sticky
  `tp1HitAt`, partial done once the position is smaller than the placed lot);
  break-even = entry + current spread, rounded away from entry on the tick
  grid; if price is back through break-even the stop waits for the next
  sweep (MT would refuse it); the daily loss counts the whole net result
  (incl. partial and commission) at the final close, for manual trades too;
  pending AUTO orders are cancelled when their signal is no longer
  PENDING/TRIGGERED or has expired, manual orders are left to the customer.
- Follow-ups: stream prices for faster TP1 handling if 10 s proves too slow;
  F-039 web pages; owner demo run with METAAPI_TOKEN.
- PR / commit: see PR "F-038: TradeManager"

## 2026-12-09 · F-037 · Auto-trading (opt-in + ExecutionWorker)
- Status: DONE (live demo-account run pending owner METAAPI_TOKEN; web toggle in F-039)
- What changed: `@app/trading` orders code (`TradeStore`, `OrderPlacer`
  with `OrderUnconfirmedError`, `TradePlanner`) now shared by manual and
  auto trades; shared `autoTradingUpdateSchema`, `PAST_STOP` lot reason, error
  codes `TWO_FACTOR_SETUP_REQUIRED` / `INVALID_TWO_FACTOR_CODE`; billing
  `AUTO_TRADING_STATUSES`; API `TwoFactorService.confirm`,
  `ConsentsService.acceptAutoTrading`, `AutoTradingService` +
  `PUT /broker-accounts/:id/auto-trading`; core `executionJobId`; worker
  `execution` queue (`ExecutionWorker`, `AutoTrader`, `AutoTradeScheduler`,
  `ExecutionRepository`), `SignalDispatcher` schedules executions, worker env
  `ALLOW_LIVE_TRADING`. `TradingRepository.openDay` now survives a concurrent
  first call (Prisma upsert is read-then-insert on MySQL).
- Tests: API 3 (2FA required + wrong code, consent + audit, plan/account
  checks); worker 6 (placement, same job twice at once = one order, FAILED
  never resent, MARKET once entry is reached, skip reasons, scheduler) + 1
  dispatcher ordering test; trading 1 (concurrent day open).
- Decisions: auto trading needs TRIAL or ACTIVE (GRACE = signals only, per
  SPEC); every check runs again when the job runs, not only at dispatch; the
  trade row with key `auto:<account>:<signal>` is written before the order,
  so retries and duplicate jobs never double-order; an unclear broker answer
  is FAILED and left for F-038's position sync rather than resent; lots below
  the broker minimum are skipped (not rounded up).
- Follow-ups: F-038 TradeManager (TP1 partial, SL to entry, close sync,
  `DailyLossGuard.recordClosedTrade` + RISK_HALT alert); F-039 web toggle and
  pages; demo run with the owner's METAAPI_TOKEN.
- PR / commit: see PR "F-037: Auto-trading"

## 2026-12-09 · F-036 · Manual trade from signal (pre-filled, editable)
- Status: DONE (live demo-account run pending owner METAAPI_TOKEN)
- What changed: `IBrokerGateway.getSymbolSpec` + `placeOrder` (MetaApi
  POST /trade, retcodes 10008/10009/10010 accepted, MT errors inside HTTP
  200 → `BrokerTradeRejectedError`, never retried; `MetaApiOrders`);
  `@app/trading` `QuoteConverter`; shared `trades.ts` DTOs; API env
  `ALLOW_LIVE_TRADING`; API module `trades` (`TradeAccounts`,
  `TradeTicketService`, `TradesService`, repository, mapper, docs);
  `SignalsService.visible` public; shared test `FakeBroker`; web
  `BrokerAccountsApi`, `TradesApi`, `lib/trades/trade-ticket.ts`, ticket card
  on `/signals/[id]` for PENDING/TRIGGERED signals.
- Tests: gateway 7 new (spec, unknown symbol, limit + market bodies, MT
  rejection, no retry on 503, clientId length); trading 4 (conversion);
  API 10 (LIMIT/MARKET pre-fill + lot, idempotent place, market fill events,
  lot rules, REJECTED, FAILED not resent, live + read-only blocked, scoping);
  web unit 3 + E2E 3 (pre-filled ticket, rejection then fresh key, SL side
  check, no-account hint).
- Decisions: the trade row is written before the order so double clicks
  and retries can't double-order; the MT clientId is the trade id (≤ 26
  chars) so a later sync can match positions after an unclear answer. Lots
  must be on the broker's step (never rounded for the customer). Manual
  trades are not blocked by the daily loss halt or kill switch (those stop
  auto trading, FR-26/28). Real-money accounts stay blocked until the owner
  sets ALLOW_LIVE_TRADING=true at launch.
- Follow-ups: position/close sync and TP1 management (F-038); trades
  history page (F-039); run once against an Exness demo with the owner's
  METAAPI_TOKEN.
- PR / commit: see PR "F-036: Manual trade from signal"

## 2026-12-09 · F-035 · Risk settings, position sizing, daily loss limit, kill switch
- Status: DONE (API + domain; web risk page in F-039)
- What changed: new pkg `@app/trading` (`PositionSizer`, `TradingDay`,
  `TradingRepository`, `DailyLossGuard`, `KillSwitch`, `RiskSettingsService`,
  `RiskGate`); shared `killSwitchUpdateSchema` + risk DTOs; API env
  `FEED_SERVER_OFFSET_MINUTES`; API module `risk` (`GET /risk`,
  `PUT /risk/settings`, admin `GET/PUT /risk/kill-switch`).
- Tests: trading 10 (lot rounding down to step, min/max lot, JPY/gold
  contract math, invalid input incl. zero stop distance; daily halt once at
  the limit, resets next broker day; kill switch incl. seeded boolean and
  fail-closed; risk gate reasons). API 4 (defaults, save + dedupe styles,
  range 400, kill switch admin-only and visible to customers).
- Decisions: below the broker's min lot the trade is refused instead of
  rounding up (never risk more than the customer chose). Daily loss counts
  realized P&L of closed trades against the first balance seen that broker
  day. A malformed kill switch value means halted. Trade management stays
  the owner's rule (not editable).
- Follow-ups: F-037 calls `RiskGate` + `PositionSizer` before each auto
  order and `recordClosedTrade` on close (RISK_HALT alert on `newlyHalted`);
  open-position count comes from trades/gateway there.
- PR / commit: see PR "F-035: Risk settings, position sizing, daily loss limit, kill switch"

## 2026-12-09 · F-034 · Broker accounts: connect, sync, remove
- Status: DONE (API; web pages in F-039)
- What changed: shared `BrokerAccountDto`; API env `METAAPI_TOKEN`,
  `API_TOKENS.Broker` box (gateway + wait), module `broker-accounts`
  (errors, repository, mapper, service, controller, routes, docs);
  `buildTestApp` takes `brokerGateway` and `logger`.
- Tests: API 5 with a fake gateway and a captured logger: connect → sync →
  limit 422 → duplicate 409 → remove → reconnect with a new request id;
  password absent from the DB row, logs and responses; investor password ⇒
  READONLY + auto-trade off; pending provisioning resumes with the same
  request id; rejected login leaves nothing and doesn't use the limit; 402
  without a plan; 503 without a gateway.
- Decisions: the password lives only in the request, so the "still
  detecting" case retries inside the request (3 tries, ≤10 s waits) and
  then asks the user to submit again rather than storing anything. Access
  type comes from the terminal's `tradeAllowed`. Removal keeps the row
  (trade history) as REMOVED.
- Follow-ups: open positions (FR-13) need a gateway method (F-036/F-039);
  periodic status sync worker; live check with the owner's METAAPI_TOKEN.
- PR / commit: see PR "F-034: Broker accounts"

## 2026-12-09 · F-033 · Customer signals dashboard + signal page
- Status: DONE
- What changed: shared `SignalDetailDto`, `SignalCandleDto`,
  `SignalStatsDto`, `SignalOverlaysDto`; API module `signals` (repository,
  `SignalMapper`, service with plan scope, routes, docs); web
  `SignalsApi`, `LiveClient` (`live` in `@/lib/api`), `lib/signals`
  (labels, `mergeLiveSignal`, `chartLevels`), pages `/signals` and
  `/signals/[id]` (`SignalChart` on lightweight-charts 5), header link,
  login now lands on `/signals`; deps `lightweight-charts`,
  `socket.io-client`.
- Tests: API 3 (sign-in needed; customer sees only entitled pair+style,
  404 for others, admin sees all; candles of the entry TF around the
  signal; stats). Web unit 5 (merge, chart levels, LiveClient, stats and
  detail rendering). E2E 2 (signal pushed over the faked socket appears
  on top with "New"; detail page draws the chart canvas, levels,
  confluences, explanation).
- Decisions: visibility follows the current plan (not the plan at signal
  time), so upgrading shows the pair's history. BREAKEVEN is counted
  apart and left out of the win rate. Overlays drawn as price lines (POI
  top/bottom, target liquidity/structure); Lightweight Charts has no boxes.
- Follow-ups: manual trade button on the signal page comes with F-036.
- PR / commit: see PR "F-033: Customer signals dashboard + signal page"

## 2026-12-09 · F-032 · Signal dispatcher (live + alerts to entitled users)
- Status: DONE
- What changed: core `DISPATCH_SIGNAL_JOB` / `dispatchJobId`,
  `LIVE_EVENTS_CHANNEL`, `liveMessageSchema`, `ILivePublisher`; shared
  `LIVE_EVENTS`, `SignalAlertDto`; worker `jobs/dispatch` (repository,
  `SignalAlert` formatting, `SignalDispatcher`, `SignalDispatchWorker`,
  `DispatchScheduler`, `SignalListeners`, `RedisLivePublisher`, wiring);
  API `src/live` (`LiveGateway` on Socket.IO 4.8, `RedisLiveSubscriber`)
  started in `server.ts`.
- Tests: worker 6 (alert text with symbol digits, fan-out, skips, queue +
  listeners, MySQL: only the user with an active plan + that pair + that
  style gets the alert and live event, retry stores no second alert); API 3
  (socket refused without/with bad token, event reaches only listed user on
  all tabs, subscriber ignores other channels and bad messages).
- Decisions: dispatch runs right after the signal is stored, not after the
  AI explanation (time sensitive). The worker decides recipients; the API
  only relays. Plain Redis pub/sub instead of the Socket.IO Redis adapter
  (one channel, every API instance relays to its own sockets). Socket auth
  is checked at connect; clients reconnect with a fresh token. A retried
  dispatch job may re-send the live event (clients dedupe by signal id);
  stored alerts are not repeated.
- Follow-ups: F-033 web consumes `signal.created`; F-037 adds auto-trade
  enqueue to the dispatcher.
- PR / commit: see PR "F-032: Signal dispatcher"

## 2026-12-09 · F-031b · Web alert settings + browser push
- Status: DONE
- What changed: web `/settings/alerts` (preferences form, Telegram card,
  push card), "Alerts" header link, `NotificationsApi`,
  `lib/notifications/alert-form.ts` + `push-registrar.ts`, `public/sw.js`;
  shared `quietHoursWindowSchema`; ESLint serviceworker globals for
  `apps/web/public`.
- Tests: web unit 8 (form mapping, quiet-hours validation only when on,
  PushRegistrar with a fake browser, card rendering); E2E 3 (save prefs with
  quiet hours incl. bad time zone, Telegram deep link, push on/off posts and
  deletes the subscription).
- Decisions: quiet hours default to 22:00–07:00 in the browser's time zone.
  Push is per browser ("On in this browser"), the server count shows all of
  the user's browsers. The service worker opens only same-origin URLs.
  E2E replaces `PushManager` in the page because headless Chromium has no
  push service; the real service worker still registers.
- Follow-ups: live check needs owner VAPID keys + Telegram bot.
- PR / commit: see PR "F-031b: Web alert settings + browser push"

## 2026-12-09 · F-031 · Notifications: Telegram + browser push
- Status: DONE (API + worker; web settings page split to F-031b)
- What changed: core `INotificationChannel` / `ChannelTarget`,
  `SEND_NOTIFICATION_JOB` / `notificationJobId`, `BaseWorker.limiter`; new pkg
  `@app/notifications` (`TelegramBotApi` + `TelegramChannel`, deep links,
  `/start` parsing, `WebPushChannel` on `web-push` 4, `QuietHours`,
  `NotificationPolicy`, `NotificationRepository`, `Notifier`,
  `NotificationSender`); worker `jobs/notifications`; API module
  `notifications`; shared notification DTOs; env TELEGRAM_* / VAPID_*.
- Tests: notifications pkg 16 (channels with fake fetch / push sender,
  quiet hours across midnight and time zones, policy, MySQL: queue per
  channel, no resend, signal alert once, quiet hours, gone targets, retry vs
  permanent errors); worker 3; API 5 (preferences, deep link + webhook
  secret + one-time token, push subscribe/unsubscribe, 503 without keys).
- Decisions: every alert is kept in-app; Telegram/push only per prefs.
  Quiet hours mute everything except RISK_HALT (signals are too time
  sensitive to delay). Quiet hours carry their own time zone. Push counts
  as sent when one browser got it (no repeat on the others). The webhook
  always answers 200 once the secret matches, so Telegram doesn't re-send.
  `web-push` 4 has no types: a small local `web-push.d.ts`.
- Follow-ups: owner to create the bot (token, username), pick a webhook
  secret and generate VAPID keys; F-031b web settings + service worker;
  F-032 uses `Notifier` for SIGNAL_NEW.
- PR / commit: F-031 PR

## 2026-12-09 · F-030 · Pair selection with plan limits (EntitlementService)
- Status: DONE
- What changed: `@app/billing`: `EntitlementPolicy` (pure rules),
  `EntitlementService` (`forUser`, `replaceSelection`, `isEntitled`,
  `entitledUsers(symbolId, style)`), `UserSymbolRepository`,
  `SymbolSelectionError` (422); shared `userSymbolsUpdateSchema`,
  `MySymbolsDto`; API module `user-symbols` (`GET/PUT /me/symbols`); web
  page `/symbols` ("My pairs", header link), `MySymbolsApi`,
  `lib/symbols/selection.ts`.
- Tests: billing 8 policy unit + 4 MySQL (limit, styles, no subscription,
  downgrade, fan-out list); API 3 (401, 402, save / 422 limit / 422 style /
  400 duplicate / downgrade then keep); web 5 unit + 2 Playwright.
- Decisions: signals go to TRIAL, ACTIVE and GRACE subscriptions. Saving
  replaces the whole list (PUT) and needs one of those (402 otherwise). A
  pair can only follow styles its plan includes. After a downgrade the
  stored picks stay; the oldest `maxSymbols` keep signals and the page asks
  the user to choose (FR-9) — nothing is deleted for them. Kept pairs keep
  their original pick time (their place in that order).
- Follow-ups: F-032 dispatch uses `entitledUsers`; onboarding wizard (FR-5)
  can embed the same picker; plan change flow is still 409 pending owner
  proration rules (F-015).
- PR / commit: F-030 PR

## 2026-12-09 · F-029 · AI signal explanations (grounded)
- Status: DONE
- What changed: core `ILlmClient` / `LlmError` (kind + retryable),
  `QUEUE_NAMES.EXPLANATION`, `EXPLAIN_SIGNAL_JOB` / `explainJobId`; new pkg
  `@app/llm`: `ClaudeClient` (official `@anthropic-ai/sdk`, default model
  `claude-opus-5-5`, server-side refusal fallbacks `fallbacks: "default"`,
  stop-reason checks, SDK errors → `LlmError`), `PriceGuard`,
  `SignalExplainer`; worker `jobs/explanation` (`ExplanationRepository`,
  `ExplanationService`, `ExplanationWorker`, `ExplanationScheduler`);
  `AnalysisService` takes `{ listener }` and calls it for each new signal.
  Env: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_EFFORT`.
- Tests: llm 19 (client request shape, refusal/max_tokens/empty, error
  mapping; guard spellings, timeframe labels, strays; explainer retry and
  never-ungrounded); worker: service outcomes with fakes, job validation and
  registration, enqueue failure is swallowed, MySQL: explained once, re-run
  skipped, analysis enqueues exactly one `explain:<id>` job per new signal.
- Decisions: the model only explains; every number in its text must appear
  in the signal JSON (or be a rule number 1, 2, 3, 50, 100), else one retry
  that names the stray numbers, then no explanation (signal still
  published). Short timeframe digits (`H4`, `M15`) are labels, not numbers.
  Rate limits/outages are retried by the queue; refusals, bad key and
  ungrounded text are final. Generated once: the write only fills an empty
  column. Enqueue errors are logged, not thrown (a retried candle job would
  not re-create the signal).
- Follow-ups: owner to provide ANTHROPIC_API_KEY (and optionally choose a
  cheaper model); a live smoke test once the key is set; F-032 dispatch can
  wait for or skip the explanation.
- PR / commit: F-029 PR

## 2026-12-09 · F-028 · AnalysisWorker, signal persistence and lifecycle
- Status: DONE
- What changed: engine `SignalLifecycle` (pure lifecycle state machine +
  result in R), now also used by the backtester's `TradeSimulator`; worker
  `jobs/analysis` (`AnalysisRepository`, `AnalysisService`,
  `SignalTracker`, `AnalysisWorker` on the `analysis` queue, enabled with
  DATABASE_URL); shared `jobs/candle-source.ts`.
- Tests: 4 engine lifecycle tests; worker: decision timeframes, unknown
  symbol, job validation/registration, and MySQL flows: no signal before
  the CHoCH, one signal at its close (exact levels, snapshot, expiry), a
  repeated close and a bypassed open-signal check never duplicate (unique
  dedupe key), M1 closes move PENDING → TRIGGERED → TP1_HIT → TP_HIT with
  +3.85R and closed signals stop being tracked.
- Decisions: each style runs at the close of its finest entry timeframe
  (SCALP M1, DAY M5, SWING H1) on the last 300 closed bars per timeframe,
  the same window and code as the backtester. Live spread is not known yet
  ⇒ 0 (no spread filter / SL widening until the broker feed gives it).
  Lifecycle is tracked on M1 closes (the backtester defaults to the finest
  entry timeframe; pass `executionTimeframe: 'M1'` for the same
  granularity). Status moves use `updateMany where status = previous` so a
  late job can't overwrite a newer state. Only active symbols get new
  signals; open signals of a deactivated symbol keep being tracked. The
  snapshot stores bias, POI, trigger, target and RR (enough for the AI
  explanation and chart replay; full detector output is recomputable from
  candles + config version).
- Follow-ups: F-029 explanation and F-032 dispatch hook onto "signal
  created"; INVALIDATED (close beyond the POI before entry) is unreachable
  with a limit entry and is not set.
- PR / commit: F-028 PR

## 2026-12-09 · F-027b · Backtest runs (queue, worker, admin API)
- Status: DONE
- What changed: core `QUEUE_NAMES.BACKTEST`, `IJobQueue` (`TOKENS.JobQueue`:
  `BullJobQueue`, `RecordingJobQueue`, `NoJobQueue`), `BACKTEST_RUN_JOB` /
  `backtestJobId`; shared `backtestCreateSchema` / `backtestListQuerySchema`;
  migration `backtest_run_options` (`options`, `error` on `backtest_runs`);
  worker `jobs/backtest` (`BacktestRunRepository`, `BacktestRunService`,
  `BacktestWorker`, enabled with DATABASE_URL); API module `backtests`
  (admin-only `/admin/backtests`). Seed engine configs now use the
  `EngineConfig` shape `{ structure, zone, liquidity, range, signal }`.
- Tests: worker 8 (service with fakes, failure modes, seed configs parse,
  worker validation/registration, MySQL run end-to-end: DONE, +3.85R trade,
  retry no-op); API 5 flows (queue + job id, get/list, trades decimals,
  default active config, validation, admin-only); core job queue test.
- Decisions: one job per run (`backtest:<runId>`); a run covers ≤ 366 days
  and ≤ 20 symbols; candles loaded per style timeframe from
  `from − lookback × TF × 2` (weekends/holidays) to `to`; unfilled
  (expired) signals are stored too, with `entryTime` = signal time and
  `meta.filled = false`. Engine/zod errors mark FAILED without retry; other
  errors mark FAILED and rethrow so BullMQ retries (the retry clears trades).
  Existing DBs seeded with the old flat engine params parse as engine
  defaults (unknown keys ignored).
- Follow-ups: long SCALP windows are slow (one engine run per M1–M5 bar);
  progress reporting and the admin UI come with F-041.
- PR / commit: F-027b PR

## 2026-12-09 · F-027 · Backtester package (replay, trade simulation, metrics)
- Status: DONE (persistence, queue and admin runs split to F-027b)
- What changed: `packages/backtester`: `CandleWindow` (candles closed at a
  time, MN1 closes at the next calendar month), `TradeSimulator`,
  `MetricsCalculator`, `BacktestRunner`; depends on `@app/analysis-engine`.
- Tests: 19 backtester tests: every trade path (TP, SL, break-even after
  TP1, stop-first ambiguity, fill-bar stop, expiry, gap fill, SELL mirror,
  costs, end of data), candle windows, metrics, and a runner replay of the
  engine's golden Day setup (+3.85R, signal only after the CHoCH closes,
  no duplicate setup, expiry, spread).
- Decisions: decision points = closes of the finest entry-timeframe bar;
  the engine sees the last 300 closed bars per timeframe (F-028 live
  analysis must use the same window so live = backtest). One signal at a
  time per symbol & style (live "no open signal" rule); a dedupe key is
  used once. Entry = limit at the signal entry (a gap fills at the entry,
  never better). When one bar reaches the stop and a target, the stop
  wins; the fill bar only checks the stop. Results in R: partial = 50 % at
  TP1 (1:2), the rest at stop-to-entry or final TP; spread + commission in
  points charged once per trade. The "lot < 2 × min lot ⇒ no partial" rule
  needs lot sizes and is not modelled (R-based). Walk-forward and the
  visual review tool come with F-041.
- Follow-ups: F-027b persistence/admin runs; owner to share a spread/
  commission per symbol for realistic runs.
- PR / commit: F-027 PR

## 2026-12-09 · F-026 · Engine: signal pipeline (scenario, confluences, RR, signal)
- Status: DONE (F-025 Wyckoff set to NEEDS_OWNER, see below)
- What changed: `packages/analysis-engine/src/config/engine-config.ts`
  (`EngineConfig`: style, version, all detector params + signal params) and
  `src/pipeline`: `TimeframeAnalyzer`, `LtfTriggerFinder`,
  `ScenarioBuilder`, `ConfluenceScorer`, `RiskRewardCalculator`,
  `SignalBuilder`, `StylePipeline` + `ScalpPipeline` / `DayPipeline` /
  `SwingPipeline` (factory `StylePipeline.for(config)`).
- Tests: 31 new engine tests (140 total): golden Day BUY signal (D1 demand
  POI → M15 sweep + CHoCH, exact output), mirrored SELL, mid entry, spread
  in SL, no signal before the CHoCH closes, stable setup after it, POI
  time gating, every filter (RR, confluences, spread, open signal, neutral
  bias, no data, stale trigger, close through POI), Swing and Scalp
  timeframes, config floors and RR maths.
- Decisions: `minConfluences` / `minRiskReward` can only be raised (zod
  floor = owner rule); TP1 = 1:2 is not configurable. POI search order =
  structure TFs, then bias TFs lowest first; the POI must be known (its
  creation bar closed) before the LTF touch. LTF trigger = latest external
  CHoCH/BOS in the bias direction within `triggerMaxAgeBars` (30) after a
  touch; entry zone = the valid LTF zone created by that break (pivot >
  internal range > range), else an FVG left during the reaction. Entry =
  zone edge (or mid, rounded away from the stop). SL = min(zone low, sweep
  wick) − ceil(0.1 × ATR) − spread (mirrored for sells). Final TP = nearest
  opposing liquidity pool beyond the entry on the POI TF, else its targeted
  swing, else the bias TFs; no "pick a further target to pass RR". Score =
  POI zone score. Confluences now: HTF bias, premium/discount of the entry,
  liquidity swept, FVG, LTF CHoCH, fresh entry zone, range deviation, BB
  range, flip zone. `dedupeKey = symbol|style|direction|entryTf|zone base
  time`; `expiresAt` = last entry bar close + style expiry (2h/12h/5d).
- Follow-ups / open questions:
  - Owner (F-025 Wyckoff): proposal = accumulation/distribution as a range
    (§6) with phases: selling climax/automatic rally/secondary test bound
    the range, a *spring* = a range deviation below the low closing back
    inside, *LPS* = the first higher low after the spring that holds above
    the range low, then sign of strength = breakout. Is that how you read
    Wyckoff, and should spring/LPS count as one confluence or two?
  - F-028 persists `SignalCandidate` + the analyses snapshot; news filter
    later (§11).
- PR / commit: F-026 PR

## 2026-12-09 · F-024 · Engine: order flow state machine
- Status: DONE (countertrend order flow moved to F-024b, NEEDS_OWNER)
- What changed: `packages/analysis-engine/src/orderflow`:
  `OrderFlowStateMachine` (Range → Initiation → Mitigation → Continuation
  cycles with failure, current phase) and `FractalOrderFlow.confirm` (LTF
  continuation whose zone overlaps an HTF/MTF POI in the same direction).
  Internal order flow = the same machine fed with internal structure and
  its zones (no separate class).
- Tests: 7 new engine tests (109 total): full RIMC cycle, phase at each
  step, failure by close through the zone, BOS without pullback is not a
  continuation, fractal confirm / reject, and a prefix no-repaint test.
- Decisions: initiation = first structure break in the breakout direction,
  at or after the range breakout and before the next range forms, that
  created a zone (zone preference: range > internal range > multi pivot >
  single pivot). Mitigation = first touch of that zone. A close through the
  zone or an opposite structure break before continuation fails the cycle.
- Follow-ups / open questions (owner, F-024b): is countertrend order flow
  "LTF order flow against the HTF bias, allowed only at an HTF extreme zone,
  targeting HTF EQ, with risk cut 50%"?
- PR / commit: F-024 PR

## 2026-12-09 · F-023 · Engine: ranges, premium/discount, Bollinger range
- Status: DONE
- What changed: `packages/analysis-engine/src/ranges`: `RangeDetector`
  (formation, deviations, breakout; `asZoneInputs` for `ZoneDetector`),
  `PremiumDiscount` (EQ / premium / discount / extremes, integer maths),
  `DealingRange.current` (protected level → extreme in a trend, else the
  active range), `BollingerRangeDetector` (BB, squeeze regime, re-entry
  signals); `RangeConfig`.
- Tests: 19 new engine tests (102 total): formation, min candles/touches,
  height limit, trend ≠ range, wick and close deviations, breakout by
  distance and by time, next range after breakout, zone inputs, premium/
  discount bands, dealing range in trend and range, BB maths, squeeze
  signal, no signal outside squeeze, and prefix tests for both detectors.
- Decisions: a range forms at the first bar whose last `minRangeCandles`
  bars qualify; bounds stay fixed (deviations do not widen them); a "touch"
  is a wick within 0.1 ATR of the boundary (proposed, not in the rules);
  separate touch episodes are counted. Deviation size is checked exactly
  (distance × 100 ≤ 25 × height). The BB regime is judged on the bar before
  the close outside, because the spike itself widens the bands. Range
  deviation / reversal strategies become signals in F-026.
- Follow-ups / open questions: owner to confirm the touch tolerance.
- PR / commit: F-023 PR

## 2026-12-09 · F-019 · Market data: backfill, live M1, resampling
- Status: DONE (live run waits for the owner's MetaApi token + feed account)
- What changed: new package `@app/market-data`: `TimeBuckets` (broker
  server-midnight alignment via whole-hour offset, MT weeks from Sunday,
  months), `CandleResampler` (exact decimal-string high/low), `DecimalString`,
  `CandleRepository`, `FeedSymbolRepository`, `CandleCloser` (closes every
  timeframe as M1 arrives, also when a bucket's last minute is missing),
  `MarketFeedService` (`backfill`: broker M1/H1/D1 + resampled M2–M30,
  H4–H12, W1, MN1; `poll`: new closed M1 since the last stored one).
  Worker: `MarketDataWorker` (`poll` every MARKET_POLL_INTERVAL_MS,
  `backfill` per symbol, queued automatically for symbols with no candles),
  `candle.closed` jobs on the analysis queue with id
  `candle:<symbol>:<tf>:<time>`. New env: FEED_SERVER_OFFSET_MINUTES,
  MARKET_POLL_INTERVAL_MS, BACKFILL_M1/H1/D1_DAYS (METAAPI_TOKEN +
  METAAPI_FEED_ACCOUNT_ID switch it on).
- Tests: 21 resampling/bucket tests (every TF vs an independent integer
  aggregation, GMT+3 days, step vs direct build, W1/MN1 from D1, partial and
  open buckets); 6 MySQL tests (backfill, idempotent re-run, poll closes and
  publishes each candle once, nothing new ⇒ nothing published, missing last
  minute); 6 worker tests.
- Decisions: each TF is built from the nearest lower TF it nests in
  (M→M1, H4–D1→H1, W1/MN1→D1), so restarts need no in-memory state and
  rebuilding a bucket is an idempotent upsert. Broker H1/D1 history is kept
  as delivered; live H1/D1 are built from M1/H1. Live ingest polls MetaApi
  REST (no streaming SDK yet). Analysis jobs queue up until F-028 adds the
  consumer.
- Follow-ups / open questions: owner to supply METAAPI_TOKEN, the Exness
  feed account id and its server time offset (Exness MT5 servers are usually
  GMT+0); then compare a day of resampled candles with the terminal. M1
  retention (keep N days) to add with F-028/ops.
- PR / commit: F-019 PR

## 2026-12-09 · F-022 · Engine: liquidity pools and sweeps
- Status: DONE (curved liquidity + inducement moved to F-022b, NEEDS_OWNER)
- What changed: `packages/analysis-engine/src/liquidity`: `PoolTracker`
  (sweep = wick ≥ 0.1 ATR beyond + close back; taken = close beyond; lines
  compared exactly by integer cross-multiplication), `EqualLevelsFinder`
  (EQH/EQL within max(0.1 ATR, N points), unswept between), `TrendlineFinder`
  (≥ 3 rising lows / falling highs within 0.15 ATR, no close through),
  `LiquidityDetector` (swing, equal and trendline pools, sweeps list for
  `ZoneDetector`, buy-side/sell-side map weighted by touches × TF weight);
  `LiquidityConfig`.
- Tests: 17 new engine tests (83 total): EQH/EQL + mirror, tolerance modes,
  no pairing after a run above, sweep vs taken vs small poke, sell-side
  sweeps, rising/falling trendlines, min touches, deviation limit, line
  taken, flat lows excluded, liquidity map, and a prefix no-repaint test.
- Decisions: pool ids and levels are fixed by the swings that create them
  (pair for equal levels, first `trendlineMinTouches` swings for lines);
  later touches only raise `touches`, so nothing repaints. A swing that is
  part of an equal-level group appears in the map through the group.
- Follow-ups / open questions (owner, F-022b):
  1. Curved liquidity: is "≥ 3 swings fitting a parabola with R² ≥ 0.9"
     right, or how do you identify it on a chart?
  2. Inducement: is it "the first internal swing low (for longs) between
     price and the POI, which must be swept before entry"? Same for shorts
     with internal swing highs?
- PR / commit: F-022 PR

## 2026-12-09 · F-021 · Engine: supply & demand zones
- Status: DONE
- What changed: `packages/analysis-engine/src/zones`: `FvgDetector`,
  `PivotZoneBuilder` (single/multi-candle pivots from BOS/CHoCH impulses,
  range + internal-range zones), `ZoneLifecycle` (fresh/tested/mitigated/
  invalid, breakers), `ZoneScorer` (0–100), `ZoneDetector` (composite, roles
  extreme/decisional), `PoiSelector`; `ZoneConfig` (zod, DETECTION_RULES
  defaults, score weights must sum to 100).
- Tests: 27 new engine tests (66 total): FVG find/fill/min size, single vs
  multi pivot, zone bounds modes, impulse threshold, supply mirror, range
  zones, every validity state, breaker on CHoCH and no breaker without a
  break, extreme/decisional, score with and without context, POI selection,
  and a prefix test proving zones never repaint.
- Decisions: impulse = net body move from the first impulse candle's open
  ≥ 1.5 ATR within ≤ 3 candles, searched inside the breaking leg (between
  the protected level and the break). `auto` pivot mode prefers a
  multi-candle base when one exists. CHoCH breaks also create zones. A
  breaker needs the next structure event after the close-through to go the
  same way (§9 flip = §3 breaker). Extreme = zone of the first break of the
  current trend run, decisional = zone of the latest. Ranges (F-023) and
  sweeps (F-022) are optional inputs until those detectors exist.
- Follow-ups / open questions: F-023 feeds `ranges` and `dealingRange`, F-022
  feeds `sweeps`; owner may tune impulse/base thresholds after backtests.
- PR / commit: F-021 PR

## 2026-12-09 · F-020 · Engine: swings and market structure
- Status: DONE
- What changed: `packages/analysis-engine` gets its core: `Candle` /
  `CandleSeries` (validated, oldest first), `PriceScale` (decimal strings ⇄
  exact integer points), `IDetector`, `EngineError`, `AtrIndicator` (Wilder),
  `StructureConfig` (zod, per-TF fractal size, bias weights per style),
  `SwingDetector`, `StructureAnalyzer` (BOS, CHoCH, protected/targeted,
  staircase, swing labels), `MarketStructureDetector` (external + internal
  structure for one TF), `BiasVoter`.
- Tests: 39 engine tests: fixture tests for every §1–2 rule (fractals, flat
  tops, significance filter + warm-up, labels, BOS/CHoCH both directions,
  close vs wick, protected/targeted, staircase reset, internal leg, bias
  threshold) plus prefix tests proving swings and events never repaint.
- Decisions: prices inside the engine are integer points (price × 10^digits)
  so comparisons are exact without decimal.js in hot loops; ATR and weights
  are floats used only as thresholds and never become a price. Trend state
  is event-driven (BOS sets it, CHoCH flips it, `ranging` until the first
  break); the HH+HL / LH+LL reading is exposed as `swingTrend`. Protected
  level = lowest low (bullish) / highest high (bearish) of the leg between
  the broken level and the breaking bar. A swing is usable from the bar
  after it is confirmed. The engine throws `EngineError`, not `AppError`,
  because it must not depend on `@app/core` (Express/pino); callers map it.
- Follow-ups / open questions: owner to confirm the proposed bias weights for
  Day (D1 0.5, H12 0.3, H6 0.2) and Scalp (H6 0.6, H4 0.4); only the Swing
  example is in DETECTION_RULES. Internal swing filter default 0.5 ATR is a
  proposal.
- PR / commit: F-020 PR

## 2026-12-09 · F-018 · Symbols module, broker names and admin page
- Status: DONE
- What changed: shared `symbolCreateSchema`, `symbolUpdateSchema`,
  `symbolMapUpsertSchema` (lot comparison in integer hundredths, no floats),
  `ASSET_CLASSES`, `SymbolDto`/`SymbolMapDto`/`SymbolWithMapsDto`. API
  `symbols` module: public active list, admin list with maps, create, edit
  (name fixed), hide, broker maps (upsert per server, remove scoped to the
  symbol), `SymbolsService.specFor` for trading. Web: `SymbolsApi`,
  `/admin/symbols` (table, add/edit form, broker-name editor, hide/show),
  `RequireAuth role="ADMIN"`, Admin link in the header for admins.
- Tests: 5 API tests with MySQL (create/unique/validation, admin-only,
  edit + hide, map upsert/replace/validation/scoped delete, specFor with
  and without a map); 2 Playwright tests (admin adds symbol + broker name +
  hides it; customers blocked); form helper unit test.
- Decisions: symbols are hidden, never deleted (signals/trades refer to
  them). Unmapped brokers get the platform name and 0.01 lot rules.
- Follow-ups / open questions: owner to confirm the launch symbol list
  (SPEC §7 Q6); F-034 can fill maps automatically from MetaApi symbol specs.
  The new E2E caught a crash in the edit form (number defaults passed to a
  string-only `setValueAs`); fixed with `@/lib/forms` helpers.
- PR / commit: F-018 PR

## 2026-12-09 · F-017 · Broker gateway (MetaApi)
- Status: DONE
- What changed: `@app/broker-gateway`: `IBrokerGateway` + types (decimal-string
  money, `Timeframe` from shared), `MetaApiGateway` (provisioning, deploy,
  undeploy, remove, status, account info, candles, current price),
  `MetaApiHttpClient` per host, `MetaApiErrorMapper`, broker errors
  (`BROKER_AUTH_FAILED`, `BROKER_SERVER_NOT_FOUND`, `BROKER_NOT_READY`,
  `BROKER_SYMBOL_NOT_FOUND` in shared `ERROR_CODES`), `PollingPriceStream`.
  Core `BaseGateway`: `requestResponse` (status + headers, for 202 +
  Retry-After) and the `mapErrorResponse` hook; mapped 4xx errors no longer
  count against the circuit breaker.
- Tests: 12 MetaApi contract tests (URLs/hosts per region, auth header,
  stable transaction id, no retry on create, 202 pending, E_AUTH /
  E_SRV_NOT_FOUND with suggestions / E_SERVER_TIMEZONE, deploy/undeploy/remove,
  unknown states, not-deployed refusal, region host-injection guard, candle
  order and decimal strings, price, malformed data rejected), 2 stream tests,
  3 core gateway tests.
- Decisions: REST over the MetaApi SDK: same retry/timeout/breaker/logging as
  our other gateways, no heavy dependency, easy to fake. Endpoints follow
  metaapi.cloud docs (provisioning createAccount/readAccount/deploy, client
  readAccountInformation/readSymbolPrice, market data readHistoricalCandles);
  the regional host pattern is inferred from the documented New York hosts.
  Prices arrive as JSON numbers and are turned into strings straight away.
- Follow-ups / open questions: owner to create a MetaApi account and provide
  `METAAPI_TOKEN` (and the Exness demo feed account, F-019) so the gateway can
  be checked against the real service; DELETE/undeploy endpoints are assumed
  from the REST conventions and need that check. Order placement comes with
  the trading features.
- PR / commit: F-017 PR

## 2026-12-09 · F-016 · Web: auth, pricing, checkout and billing pages
- Status: DONE
- What changed: new package `@app/ui` (Button, TextField, CheckboxField,
  SelectField, Card, Alert, Badge, Spinner). Web: `AuthApi`, `PlansApi`,
  `BillingApi`, `ConsentsApi`; `SessionManager` + `useSession` +
  `RequireAuth`; `ApiClient` retries once after a shared token refresh on 401.
  Pages: login (with 2FA code step), register (3 consents), verify email,
  forgot/reset password, pricing, checkout (eligibility check, USDT network
  choice), invoice (pay link, polls until paid), billing (subscription +
  invoices). Header with sign-in state and an email-confirmation banner.
  Shared: `InvoiceDto`, `SubscriptionDto`, `PAY_CURRENCIES` (+ labels). API:
  `GET /billing/invoices/:id` (own invoices only).
- Tests: 5 ui tests; 20 web unit tests (session sign-in/out, single-flight
  refresh + retry, failed refresh signs out, money formatting, safe redirects,
  invoice/subscription views); 4 Playwright E2E (signup → checkout → invoice
  page, form errors, signed-out redirect, payments-off message); API test for
  the new endpoint. Also smoke-tested the real API + web build together
  (register, reload keeps the session via the cookie, checkout message).
- Decisions: access token kept in memory only (no localStorage) to limit XSS
  damage. E2E fakes the API with `page.route` so CI needs no DB or payment
  keys; a full-stack E2E with the NOWPayments sandbox waits for the owner's
  keys. The smoke test found the 503 "payments not available" message was
  hidden as "Internal server error"; `PaymentsUnavailableError` now exposes it.
- Follow-ups / open questions: legal document pages (ToS, Risk, Privacy
  text from the owner), profile and 2FA settings pages, country picker list.
- PR / commit: F-016 PR

## 2026-12-09 · F-015 · Billing and subscriptions
- Status: DONE
- What changed: new package `@app/billing` (shared by API and worker):
  `SubscriptionLifecycle` (pure: period extension, ACTIVE→GRACE→EXPIRED,
  entitlements; GRACE keeps signals, stops auto trading), `InvoiceIssuer`
  (DB row first, `orderId` = invoice id, then the gateway; FAILED on error),
  `PaymentProcessor` (records each IPN once in `payment_webhooks`, PAID is
  final, only REFUNDED may follow, a late PAID still activates),
  `SubscriptionSweeper` (transitions + one renewal invoice per subscription,
  emails the link), repositories. API `billing` module: `POST /billing/checkout`,
  `GET /billing/invoices`, `GET /billing/subscription`,
  `POST /billing/webhooks/nowpayments` (raw body + signature), admin
  `POST /billing/admin/invoices/:id/mark-paid`. Worker `BillingWorker` on the
  `billing` queue, scheduled every `BILLING_SWEEP_INTERVAL_MS` when
  `DATABASE_URL` is set.
- Tests: 14 domain tests (paid, partial, expired + late payment, duplicate,
  unknown order, manual, renewal, grace, expiry), 7 API tests (503 without
  keys, checkout + re-use, 404, consent required, forged/tampered signature
  401, activation, duplicate IPN, 409 plan change, renewal invoice, admin
  mark-paid), 5 worker tests.
- Decisions: billing domain lives in a package so the worker reuses it.
  Grace days and renewal reminder days come from the `BILLING` app setting
  (defaults 3 and 2); `BillingPolicyRepository` reads it directly because the
  worker has no `SettingsService`. Changing plan while subscribed returns 409
  until proration is specified. Webhook answers 200 for duplicates and unknown
  orders so the provider stops retrying. `pnpm test` now runs packages one
  at a time (`--concurrency=1`): integration suites share one test database
  and the seed test counts rows. Core `Config.load` treats `KEY=` (empty) as
  unset, so the blank keys in `.env.example` no longer break startup.
- Follow-ups / open questions: NOWPayments sandbox keys from the owner;
  plan upgrade/downgrade rules; email provider (SPEC §7 Q8) for renewal mails.
- PR / commit: F-015 PR

## 2026-12-09 · F-014 · Payment gateway (NOWPayments)
- Status: DONE
- What changed: core `IPaymentGateway` (`createInvoice`, `parseNotification`),
  `PaymentStatus`, `InvalidSignatureError`. New package
  `@app/payment-gateway`: `NowPaymentsGateway` (extends `BaseGateway`,
  `x-api-key`, sandbox/live base URL, POST `/invoice` never retried, zod
  response check) and `IpnSignature` (HMAC-SHA512 over the JSON with keys
  sorted recursively, `x-nowpayments-sig`, constant-time compare). Status
  map: waiting→WAITING; confirming/confirmed/sending→CONFIRMING;
  partially_paid→PARTIALLY_PAID; finished→PAID; failed/refunded/expired.
  Idempotency key `NOWPAYMENTS:<payment_id>:<status>`. Amounts stay strings.
- Tests: 18 unit tests (signature sorting, tamper/missing/wrong secret,
  request body + headers + URLs, no retry on 500, bad response, every status,
  unknown status refused even when signed).
- Decisions: the IPN fixture follows the payload shape in NOWPayments' docs;
  it is not a capture from a live account (no sandbox key yet). Gateway is a
  package so the worker can use it for renewal invoices (F-015).
- Follow-ups / open questions: owner to create a NOWPayments sandbox account
  and provide `NOWPAYMENTS_API_KEY` + `NOWPAYMENTS_IPN_SECRET` (secrets go in
  the environment, never in the repo); then record a real IPN as a fixture.
- PR / commit: F-014 PR

## 2026-12-09 · F-013 · Plans module + admin editing
- Status: DONE
- What changed: `modules/plans/`: `GET /plans` (active, by `sortOrder`),
  `GET /plans/:code`, admin-only `GET /plans/admin`, `POST /plans`,
  `PATCH /plans/:id`, `DELETE /plans/:id` (deactivates). `PlansService`
  (`getActiveByCode` for checkout in F-015), `PlansRepository`, `PlanMapper`
  (`priceUsd` as `"49.00"`, built with `Prisma.Decimal`, never floats).
  Shared: `planUpdateSchema` (partial, no defaults, code not editable),
  `PlanDto`; `planUpsertSchema` rebuilt on the same field list.
- Tests: 4 MySQL flows (create + unique code, customer 403 / anonymous 401,
  edit price/limits with code unchanged + empty/unknown edits, public list
  hides deactivated plans which stay in the DB), shared schema tests.
- Decisions: plans are deactivated, never deleted, so subscriptions and
  invoices keep a valid plan. Admin changes are logged with the actor id
  until the audit log (F-042).
- Follow-ups / open questions: admin UI comes with F-040.
- PR / commit: F-013 PR

## 2026-12-09 · F-012 · Consents & country check
- Status: DONE
- What changed: `settings` module (`SettingsService` reads `app_settings` with
  zod + defaults: `BLOCKED_COUNTRIES`, `LEGAL_VERSIONS`); `consents` module:
  `GET /consents/documents`, `GET /consents/me`, `POST /consents` (current
  version only), `GET /consents/eligibility`; `EligibilityService`
  (`check` / `assertCanSubscribe`: country set and not blocked + all current
  consents). Sign-up now also requires `acceptPrivacyPolicy` and stores all
  three consents at the versions from `LEGAL_VERSIONS` (replaces the
  hard-coded `LEGAL_DOC_VERSIONS`). `ClientMeta` moved to `http/client-meta.ts`.
- Tests: 5 MySQL flows (versions, sign-up consents → eligible, US blocked,
  bumped version needs re-acceptance and stale version refused, auth needed),
  eligibility and settings unit tests; register tests updated.
- Decisions: country blocking applies to subscribing, not to sign-up (FR-4).
  `AUTO_TRADING` consent is not accepted here; it's per broker account (F-037).
  Changing a version in admin forces re-acceptance before (re)subscribing.
- Follow-ups / open questions: final blocked-country list waits on SPEC §7 Q2
  (company and target countries). Admin editing of settings comes with F-040.
- PR / commit: F-012 PR

## 2026-12-09 · F-011 · Two-factor auth (TOTP)
- Status: DONE
- What changed: `Totp` (RFC 6238, SHA1/30 s/6 digits, ±1 step, base32,
  otpauth URL; no new dependency), `TwoFactorService`, `TwoFactorController`
  with `POST /auth/2fa/setup|enable|disable`; login checks `totpCode` when 2FA
  is on. Core `SecretBox` (AES-256-GCM, `v1:iv:tag:data`) encrypts the seed.
  Migration `two_factor_last_step` adds `users.twoFactorLastStep` so every
  code works once. New env: `ENCRYPTION_KEY` (64 hex, required), `TOTP_ISSUER`.
- Tests: RFC 6238 test vectors, replay/window tests, SecretBox tamper tests,
  5 MySQL flow tests (setup stores encrypted seed, enable needs setup + valid
  code, login requires code and refuses reuse, disable needs password + code,
  routes need auth).
- Decisions: setup keeps 2FA off until a code confirms it; disabling needs
  password and code; password is checked before the code at login so codes
  can't be probed without it.
- Follow-ups / open questions: recovery codes (lost phone) and making 2FA
  mandatory for admins (ARCHITECTURE §7) come with the admin work (F-040).
  Losing `ENCRYPTION_KEY` makes stored seeds unreadable: keep it in the secret
  manager with backups.
- PR / commit: F-011 PR

## 2026-12-09 · F-010 · Auth module
- Status: DONE
- What changed: `apps/api/src/modules/auth/`: register (creates user + ToS/Risk
  consents in one write, mails a verify link), login, refresh, logout, me,
  verify-email, resend-verification, forgot-password, reset-password.
  Classes: `AuthService`, `AccountService`, `SessionService`,
  `AccessTokenService` (jose, HS256, 15m), `PasswordHasher` (argon2id, dummy
  verify for unknown emails), `SecureTokens` (256-bit tokens, only HMAC
  stored), `AuthCookie`, `AuthGuard`, 3 repositories. Core: `IMailer` +
  `LogMailer`/`RecordingMailer`, `Duration` env parser, `set-cookie` redacted.
  Shared: `AuthSession`, auth error codes, `LEGAL_DOC_VERSIONS`.
  New env: `JWT_ACCESS_SECRET`, `AUTH_TOKEN_SECRET` (min 32 chars),
  `REFRESH_TOKEN_TTL`, `WEB_BASE_URL`, `COOKIE_SECURE`, `AUTH_RATE_LIMIT_*`
  (replaces `JWT_REFRESH_*`).
- Tests: 12 MySQL flow tests (register, duplicate, login, rotation + reuse
  revokes session, logout, expired access token, verify once, resend voids old
  link, reset signs out everywhere and works once, expired reset, suspended,
  2FA required), 8 HTTP tests (guard, validation, rate limit 429, OpenAPI),
  10 unit tests. Smoke-tested the built API with curl against MySQL.
- Decisions: refresh token = `<sessionId>.<secret>` so a reused (old) token
  is detected and the session revoked; clients must refresh one at a time.
  Logins allowed before email verification (features gate on it later).
  Forgot-password always answers 202. Accounts with 2FA get
  `TWO_FACTOR_REQUIRED` until F-011 adds TOTP. Emails are logged (bodies only
  outside production) until an email provider is chosen.
- Follow-ups / open questions: owner to pick an email provider (e.g. Postmark,
  Amazon SES, Resend, SMTP). Audit log entries for login come with F-042.
  Mobile clients will need the refresh token in the body (later).
- PR / commit: F-010 PR

## 2026-12-09 · F-009 · CI on GitHub Actions
- Status: DONE
- What changed: `.github/workflows/ci.yml` runs on every PR and push to
  `main`: MySQL 8.4 + Redis 7.4 services, `pnpm install --frozen-lockfile`,
  format:check, lint, typecheck, `db:deploy` on the test DB, test (with
  `TEST_DATABASE_URL` / `TEST_REDIS_URL`, so integration tests run), build.
  `DatabaseClient.toPoolConfig` now sets `allowPublicKeyRetrieval` (or TLS
  with `?ssl=true` in the URL).
- Tests: new `toPoolConfig` TLS test. The first CI run caught a real bug:
  with MySQL 8's `caching_sha2_password`, the mariadb driver can't log in
  until the server has cached the password (cold server, no TLS), so health
  returned 503. Reproduced locally with `FLUSH PRIVILEGES`, fixed, verified.
- Decisions: migrations run in a CI step before tests, so parallel test
  packages never race on them. Production should use `?ssl=true`.
- Follow-ups / open questions: check Prisma CLI accepts the `ssl` URL param
  when deploying to production. Next: F-010 auth.
- PR / commit: F-009 PR #10

## 2026-12-09 · F-008 · Web skeleton (`apps/web`)
- Status: DONE
- What changed: `@app/web` on Next.js 16.5 (App Router, Turbopack,
  `output: 'standalone'`, no `x-powered-by`), React 19, Tailwind CSS v4 via
  `@tailwindcss/postcss` with dark theme tokens (surface, border, brand,
  buy/sell), root layout + metadata, TanStack Query `Providers`, `ApiClient`
  base class (envelope unwrap, bearer token hook, `ApiClientError` with code
  / requestId, pagination, network/204 handling) + `HealthApi`, home page
  using `@app/shared` constants and a live `ApiStatus` badge.
  ESLint: `@next/eslint-plugin-next` + `eslint-plugin-react-hooks` for
  `apps/web`. `typecheck` runs `next typegen` first so a fresh checkout works.
- Tests: 5 ApiClient tests + SSR render test of the home page (Vitest).
  `next build` passes; `next start` served the page (200, content checked).
- Decisions: plain `@next/eslint-plugin-next` + react-hooks instead of
  `eslint-config-next` to avoid clashing with the root typed config.
- Follow-ups / open questions: `packages/ui` gets created when the first
  shared component is needed (F-016). Next: F-009 CI.
- PR / commit: F-008 PR

## 2026-12-09 · F-007 · Worker skeleton (`apps/worker`)
- Status: DONE
- What changed: core gained `QUEUE_NAMES` (system, market-data, analysis,
  signal-dispatch, execution, trade-management, notifications, billing),
  `QueueProducer` (default retry options, `toJobId` making ids BullMQ-safe,
  idempotent enqueue by `jobId`, `schedule` via job schedulers),
  `WorkerRegistry` + `IManagedWorker` (start enabled queues, reject
  duplicates/unknown, graceful stop). `apps/worker`: zod env
  (`REDIS_URL`, `WORKER_QUEUES`, `HEARTBEAT_INTERVAL_MS`), `createWorkers`
  list, `HeartbeatWorker` sample job (records `worker:heartbeat` in Redis
  with TTL, reports queue lag), `main.ts` with heartbeat scheduler and
  SIGTERM/SIGINT shutdown.
- Tests: core +5 (job ids, registry), worker 4 unit + 2 real-Redis
  integration (sample job processed end to end; duplicate `jobId` deduped).
  Ran the built worker: heartbeat processed every second and written to
  Redis; clean shutdown. Full suite with integration env: all green.
- Decisions: **fixed a hidden gap** — Turbo strips undeclared env vars, so
  DB/Redis integration tests were silently skipped under `pnpm test`;
  `TEST_DATABASE_URL`/`TEST_REDIS_URL` are now declared on the `test` task.
- Follow-ups / open questions: none. Next: F-008 web skeleton.
- PR / commit: F-007 PR

## 2026-12-09 · F-006 · API skeleton (`apps/api`)
- Status: DONE
- What changed: `@app/api` Express 5 app. `AppFactory` (request id,
  pino-http, helmet, CORS allow-list, JSON 1 MB limit, rate limit on
  `/api/v1` with Redis store, modules via `ModuleRegistry`, 404 + error
  envelope), `ApiContainer` (config, logger, clock, event bus, Prisma, Redis,
  health checks, `ApiDocs`), zod env (`apiEnvSchema`), `server.ts` (graceful
  SIGTERM/SIGINT shutdown). First module `health`: `GET /api/v1/health`
  (readiness: DB + Redis with 2 s timeout, 503 when degraded) and
  `/health/live`. `GET /api/v1/openapi.json` (OpenAPI 3.1 generated from
  zod via `@asteasolutions/zod-to-openapi`).
- Tests: 12 unit/HTTP tests (404 envelope, security headers, request id,
  CORS allow/deny, malformed JSON, 429 envelope, OpenAPI doc, config,
  health up/degraded/liveness) + 1 integration test with real MySQL + Redis
  (`TEST_DATABASE_URL`, `TEST_REDIS_URL`). Also ran the built server: health
  reported database and redis `up`, OpenAPI 200, clean shutdown.
- Decisions: apps compile with `declaration: false` (no portable-type noise
  from Express handler types). `@app/shared` + `@app/database` imported by
  the API without build errors (completes F-005's api check).
- Follow-ups / open questions: none. Next: F-007 worker skeleton.
- PR / commit: F-006 PR

## 2026-12-09 · F-005 · Shared package (`packages/shared`)
- Status: DONE
- What changed: `@app/shared` (browser-safe, only depends on zod):
  enums mirroring Prisma, `TIMEFRAME_MINUTES`, `TIMEFRAME_GROUPS`,
  `STYLE_TIMEFRAMES` (owner mapping), `SIGNAL_RULES`, `TRADE_MANAGEMENT`,
  `RISK_LIMITS`, `ERROR_CODES`, API envelope types (`ApiSuccess`,
  `ApiErrorBody`, `Paginated`...; `@app/core` now re-exports these instead of
  its own copy), zod DTOs: common (id, email, password, `decimalString`,
  country, pagination), auth (register with required consents, login +
  TOTP, verify, forgot/reset), trading (risk settings with bounds, symbol
  selection, broker connect, signal list query, manual trade with SL/TP side
  check + idempotency key), plans (admin upsert, checkout).
- Tests: 27 in shared (DTOs, constants, browser-safety scan) + 17 enum
  parity tests in `@app/database` (moved there to avoid a
  shared → database → core → shared cycle). All checks green.
- Decisions: decimals cross the API as strings (`decimalString`) to honour
  the no-floats rule. Root `pnpm lint` now builds `packages/*` first (turbo,
  cached) because type-aware ESLint needs the built `.d.ts` of workspace deps.
- Follow-ups / open questions: none. Next: F-006 API skeleton.
- PR / commit: F-005 PR

## 2026-12-09 · F-004 · Database package (`packages/database`)
- Status: DONE
- What changed: Prisma **7.10** setup: `prisma.config.ts` (URLs + seed; loads
  root `.env`), generator `prisma-client` → `src/generated/prisma` (ESM, `.js`
  imports, git-ignored, generated on build/typecheck/test), MySQL via
  `@prisma/adapter-mariadb`. `DatabaseClient.create()` (URL → pool config,
  UTC), `PrismaTransactionRunner` (implements core `ITransactionRunner`),
  first migration `20261209164212_init` (27 tables), `DatabaseSeeder`
  (idempotent upserts): 3 plans ($49/$99/$199, 5/10/15 symbols), 15 launch
  symbols, engine config v1 per style (DETECTION_RULES defaults incl. ≥3
  confluences, RR ≥ 3, 50% at 1:2), app settings (kill switch off, US blocked,
  trial disabled, billing, legal versions), admin user (argon2id; one-time
  generated password if `SEED_ADMIN_PASSWORD` empty). Root scripts
  `db:generate|migrate|deploy|reset|seed|studio`.
- Tests: 7 unit tests (seed data rules, URL parsing) + 4 integration tests
  against MySQL when `TEST_DATABASE_URL` is set (seeding idempotent, argon2id
  hash verifies, Decimal precision, real Prisma delegate works with core
  `BaseRepository`, transaction rollback). Ran green locally against the
  Docker MySQL twice (re-runnable). Lint/typecheck/test/build/format green.
- Decisions: Prisma 7 needs a driver adapter and moves URLs out of the
  schema. Test DB is prepared with **`migrate deploy`** (non-destructive);
  Prisma refuses `migrate reset` when run by an AI agent without the owner's
  explicit consent, so tests never rely on resets. Plan prices are only set on
  create, so re-seeding never overwrites admin edits.
- Follow-ups / open questions: confirm launch symbols, broker accounts per
  plan (seeded 1/2/3), and whether Exness feed names use the `m` suffix.
  CI (F-009) must set `TEST_DATABASE_URL` so integration tests run.
- PR / commit: F-004 PR

## 2026-12-09 · F-003 · Core base classes (`packages/core`)
- Status: DONE
- What changed: `@app/core` now provides
  - errors: `AppError` + `ValidationError`, `UnauthorizedError`,
    `PaymentRequiredError`, `ForbiddenError`, `NotFoundError`,
    `ConflictError`, `RateLimitError`, `ExternalServiceError`, `ConfigError`
  - `Config` (zod-validated env, frozen, fails fast without leaking values),
    `baseEnvSchema`
  - `LoggerFactory` (pino, ISO time, redaction of passwords/tokens/secrets/
    auth headers up to 2 levels deep)
  - DI: tsyringe re-exports, `TOKENS`, `createChildContainer`
  - `IClock` + `SystemClock` / `FixedClock`; `IEventBus` + `InMemoryEventBus`
  - HTTP: `BaseController` (envelope helpers, async error wrapping),
    `ErrorHandler` middleware, `ValidationPipe` (parse + middleware),
    `ApiResponse`/`Paginated` types
  - `BaseService` (scoped logger, `withTransaction` via `ITransactionRunner`)
  - `BaseRepository` (generic CRUD + pagination over a Prisma-like delegate,
    soft delete)
  - `BaseModule` + `ModuleRegistry` (register + mount routers)
  - `BaseWorker` (BullMQ wrapper: zod job validation, logging, graceful stop,
    `DEFAULT_JOB_OPTIONS`)
  - `BaseGateway` (fetch with timeout, exponential retry, circuit breaker,
    zod-validated responses) + `CircuitBreaker`
- Tests: 45 Vitest tests (errors, config, logger redaction, DI/events/clock,
  HTTP via supertest, repository/service, worker, gateway/circuit breaker).
  `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm format:check`
  green; built ESM package imports fine.
- Decisions: POST/PATCH are **not retried** by `BaseGateway` unless the
  caller opts in, so orders and payments are never sent twice. Express 5's
  read-only `req.query` ⇒ validated data lives in `res.locals.validated`.
  ESLint: static-only classes allowed (class-based style); test files may use
  untyped supertest bodies and async fakes without `await`.
  `BaseRepository` is typed against a structural `CrudDelegate`; F-004 must
  confirm real Prisma delegates fit it (adjust there if not).
- Follow-ups / open questions: none for the owner. Next: F-004 database,
  F-005 shared.
- PR / commit: F-003 PR

## 2026-12-09 · F-002 · Docker Compose for MySQL + Redis
- Status: DONE
- What changed: `docker-compose.yml` (MySQL 8.4 + Redis 7.4 with healthchecks
  and named volumes), `docker/mysql/init/01-shadow-db.sql` (creates
  `trading_sass_shadow` for Prisma migrate and `trading_sass_test` for
  integration tests), root scripts `services:up` / `services:down`,
  `.env.example` (shadow/test DB URLs, port overrides), README "Local
  services" section, CLAUDE.md commands.
- Tests: `docker compose up -d --wait` → both healthy; MySQL reports
  time zone `+00:00` and utf8mb4, all 3 databases exist; Redis `PING` →
  PONG and `maxmemory-policy noeviction`; `prisma db push` of the full schema
  into the test DB succeeded (27 tables), then the test DB was reset.
  `pnpm lint && pnpm typecheck && pnpm test` green.
- Decisions: MySQL 8.4 LTS rather than 8.0; server forced to UTC
  (CLAUDE.md rule 8); Redis `noeviction` because BullMQ requires it.
- Follow-ups / open questions: none. Next: F-003 core, F-004 database, F-005 shared.
- PR / commit: F-002 PR

## 2026-12-09 · F-001 · Monorepo setup
- Status: DONE
- What changed: root `package.json` (pnpm 10 + Turborepo 2 scripts),
  `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json` (strict,
  NodeNext, decorators for tsyringe), `eslint.config.mjs` (flat config,
  typescript-eslint strict type-checked, `no-explicit-any`, `no-console`),
  Prettier, `.editorconfig`, `.nvmrc`, `.npmrc`, `.env.example`. Library
  packages `@app/core`, `@app/shared`, `@app/analysis-engine`,
  `@app/backtester`, `@app/broker-gateway` with build/typecheck/test scripts
  and a smoke test each; `@app/database` package stub (schema untouched).
- Tests: `pnpm lint && pnpm typecheck && pnpm test && pnpm build &&
  pnpm format:check` all green (5 packages, 5 smoke tests). Checked that
  ESLint rejects `any`.
- Decisions: TypeScript pinned to `~6.0` because typescript-eslint 8.75
  supports TS < 6.1 (TS 7 is out). ESM packages (`"type": "module"`) built
  with `tsc` to `dist/`. Prettier ignores `*.md` so hand-written docs keep
  their layout. Apps (`apps/api`, `apps/worker`, `apps/web`) are created in
  F-006/F-007/F-008, not here.
- Follow-ups / open questions: PR #1 (docs) must merge before this PR.
  Session branch policy required `claude/project-thread-s2n8d5` instead of
  `feat/F-001-monorepo`.
- PR / commit: see PR "F-001: Monorepo setup"

## 2026-12-09 · T-001 · Systems analysis, architecture, schema, dev loop
- Status: DONE (awaiting owner review)
- What changed: added `docs/RESEARCH.md`, `docs/SPEC.md`,
  `docs/ARCHITECTURE.md`, `docs/DETECTION_RULES.md`, `docs/FEATURES.md`,
  `docs/TASKS.md`, `packages/database/prisma/schema.prisma`, `CLAUDE.md`,
  `.claude/commands/next-feature.md`, `README.md`.
- Tests: `prisma validate` passes on the schema.
- Decisions: MetaApi for broker connectivity behind `IBrokerGateway`; owner's
  Exness MT5 account as master data feed; resample all TFs from M1;
  NOWPayments for USDT; Redis + BullMQ for workers; monorepo with pnpm +
  Turborepo; tsyringe DI with base classes.
- Follow-ups / open questions: see `docs/SPEC.md` §7 (Exness API type,
  company country, trial, broker accounts per plan, ⚠ rule definitions,
  launch symbols).
- PR / commit: first docs PR.
