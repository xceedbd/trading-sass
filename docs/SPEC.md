# Product Specification

_Status: v0.1 draft, 2026-12-09. Built from the owner interview._

## 1. Product in one paragraph
A subscription web app (SaaS) that analyses forex/metal charts with the
owner's Smart-Money / Wyckoff framework and publishes trade signals
(**entry zone, entry, stop loss, take profit**) for **scalping, day trading and
swing trading**. Customers connect their own **MT4/MT5 broker accounts** (any
broker, Exness first) and can trade **manually** from the signal or turn on
**automatic execution**. Every signal comes with a plain-language **AI
explanation**. Alerts go to **Telegram** and **browser push**. Payment is in
**USDT**.

## 2. Users & roles
| Role | Can do |
|---|---|
| Visitor | See landing page, pricing, sign up |
| Customer | Subscribe, connect brokers, choose symbols, set risk, receive signals, trade manual/auto, view history |
| Admin (owner) | Manage plans & prices, symbols, users, engine parameters, kill switch, view audit & billing |
| Support (later) | Read-only user lookup, help with broker connection |

## 3. Plans (editable in admin)
| Plan | Price / month | Max symbols | Signals | Manual | Auto |
|---|---|---|---|---|---|
| Tier 1 | $49 | 5 | ✓ | ✓ | ✓ |
| Tier 2 | $99 | 10 | ✓ | ✓ | ✓ |
| Tier 3 | $199 | 15 | ✓ | ✓ | ✓ |

- Only the number of symbols differs. Price, limits and max broker accounts per
  plan are editable in admin.
- Free trial: **proposed** 7 days, demo accounts only — _owner to confirm_.

## 4. Functional requirements

### 4.1 Account & onboarding
- FR-1 Sign up with email + password, email verification, password reset.
- FR-2 Optional 2FA (TOTP); **required** before enabling auto-trading.
- FR-3 Accept Terms, Risk Disclosure, Privacy Policy (versioned, logged).
- FR-4 Country selection; blocked countries cannot subscribe.
- FR-5 Onboarding wizard: plan → payment → connect broker → pick symbols →
  risk settings → alerts.

### 4.2 Billing (USDT)
- FR-6 Choose plan, get a USDT invoice (TRC20 default; other networks optional).
- FR-7 Subscription becomes active automatically when the payment is confirmed.
- FR-8 Renewal invoice sent 3 days before expiry; grace period (signals only,
  auto-trading off) then expiry.
- FR-9 Upgrade/downgrade; downgrade asks the user which symbols to keep.
- FR-10 Admin can mark an invoice paid manually and extend subscriptions.

### 4.3 Broker accounts
- FR-11 Connect MT4/MT5 by server + login + password; password is passed to
  the broker connection provider and **never stored** by us.
- FR-12 Investor password ⇒ read-only (signals + monitoring); master password
  ⇒ trading allowed.
- FR-13 Show connection status, balance, equity, open positions.
- FR-14 Disconnect/remove an account at any time.

### 4.4 Symbols
- FR-15 Admin manages the symbol list and per-broker symbol names.
- FR-16 Customer picks up to `plan.maxSymbols` symbols and which styles to
  follow (scalp/day/swing) per symbol.

### 4.5 Analysis & signals
- FR-17 Engine runs on every candle close for the TFs of each style (see
  DETECTION_RULES.md).
- FR-18 Signal = direction, entry zone, entry, SL, TP1 (1:2), final TP, RR,
  confluences, score, expiry.
- FR-19 Signal only if **≥ 3 confluences** and **RR ≥ 1:3**.
- FR-20 Each signal has an AI explanation generated once.
- FR-21 Signal page shows a chart with zones, liquidity, structure and the
  entry/SL/TP drawn.
- FR-22 Signal lifecycle tracked (pending → triggered → TP1 → TP/SL/BE,
  expired, invalidated) and shown with results history & stats.

### 4.6 Trading
- FR-23 Manual trade from a signal with one click (lot calculated from risk %;
  user can edit before sending).
- FR-24 Auto-trading per broker account (opt-in, separate consent, 2FA).
- FR-25 Customer sets risk % per trade, daily loss limit %, max open trades,
  which styles to auto-trade.
- FR-26 Daily loss limit reached ⇒ auto-trading halted until next trading day
  + notification.
- FR-27 Trade management: close 50% at 1:2, SL to entry, rest to final TP.
- FR-28 Admin global kill switch stops all auto-trading.

### 4.7 Notifications
- FR-29 Link Telegram via one-click deep link.
- FR-30 Browser push (PWA on iOS).
- FR-31 Per-event preferences (new signal, trade opened/closed, risk halt,
  billing) and quiet hours.

### 4.8 Admin
- FR-32 Dashboard: users, MRR, active subscriptions, signals today, open
  trades, failed jobs.
- FR-33 Manage plans/prices, symbols, symbol maps, engine parameters
  (versioned), allowed countries, app settings.
- FR-34 Backtest runner and results.
- FR-35 Audit log viewer.

## 5. Non-functional requirements
- NFR-1 Signal latency: < 5 s from candle close to notification.
- NFR-2 Execution: order sent < 3 s after signal for auto users; idempotent
  (never double orders).
- NFR-3 Availability 99.5% for API & workers.
- NFR-4 Security: OWASP top-10, secrets in vault, no broker passwords stored,
  audit log.
- NFR-5 All prices/money as decimals; all times UTC (shown in user timezone).
- NFR-6 API-first, versioned `/api/v1`, documented (OpenAPI), ready for mobile.
- NFR-7 Test coverage ≥ 80% for analysis-engine and trading/risk modules.

## 6. Out of scope for v1
Mobile apps, copy-trading between users, non-MT platforms (cTrader, TradingView
broker), news-based filters, social features, affiliate program.

## 7. Open questions for the owner
1. What exactly is the "Exness API" you have? (MT5 login, partner API, other)
2. Company country and target countries (legal review, geo-blocking).
3. Confirm free trial (7 days, demo only?).
4. Max broker accounts per plan (proposed: 1 / 2 / 3).
5. Definitions for: inducement, curved liquidity, countertrend order flow,
   Wyckoff phases (see DETECTION_RULES.md ⚠ items).
6. Which symbols at launch (e.g. XAUUSD, EURUSD, GBPUSD, USDJPY, …)?
7. Exness feed account: demo or live?
8. Email provider for verification / password-reset mails (e.g. Postmark,
   Amazon SES, Resend, or your own SMTP). Until then mails are only logged.
