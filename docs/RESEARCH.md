# Feasibility Research & Systems Analysis

_Last updated: 2026-12-09. Status: review before development starts._

This document checks every major assumption of the product against what is
actually possible today, and flags the gaps and risks honestly. Each section
ends with a **Verdict** and a **Decision / open question**.

---

## 1. Connecting customers' MT4/MT5 broker accounts

The product needs to (a) read balances/positions and (b) place, modify and
close trades on **any** MT4/MT5 broker, for many customers at once, from a
Node.js backend.

MetaQuotes does not offer a public trading API for end users. There are three
realistic paths:

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. MetaApi.cloud** (recommended for v1) | Hosted service that runs MT terminals for you and exposes REST + WebSocket + an official **JavaScript/TypeScript SDK**. You provision an account with server + login + password; you get back an `accountId`. | Works with MT4 **and** MT5, any broker. Node SDK fits our stack. Historical candles, streaming quotes, trade execution. Multi-region, failover. No Windows servers to run. | Recurring cost. Vendor dependency. Customer password is held by a third party. |
| B. Self-hosted MT5 terminals | Run one MT5 terminal per customer account on Windows (or Wine on Linux) and drive it via the `MetaTrader5` Python package or an EA bridge. | Lowest per-account cost at scale; full control. | The official `MetaTrader5` Python package is **Windows-only**; Linux needs Wine/RPyC wrappers (`mt5linux`, `mt5-remote`). One terminal ≈ one account ⇒ heavy ops (hundreds of VMs/containers). MT4 is even harder. Adds Python to the stack. |
| C. Broker-specific APIs / FIX | Integrate per broker. | Most robust. | Not "any broker"; most retail brokers (incl. Exness for retail) don't offer it. |

MetaApi pricing (from metaapi.cloud, checked 2026-12-09): **Regular $30/mo**
(shared servers, historical data), **Extended $100/mo** (dedicated servers,
priority support), **Business** for >250 trading accounts (custom). API usage is
billed pay-as-you-go on top; exact per-account rates must be confirmed with
their sales/billing page before pricing our tiers. 7-day trial, 1 free account
per plan.

Platform risk: MetaQuotes has historically blocked third-party add-ons that
modify or wrap its terminals (e.g. the 2013 Mt4i case) and has repeatedly
restricted certain brokers and regions. Any MT-based SaaS carries this risk.

**Verdict:** Feasible. Use **MetaApi** for v1 behind our own
`BrokerGateway` interface (adapter pattern) so we can add a self-hosted MT5
adapter later if volume justifies it.

**Decision / open question:** Confirm MetaApi budget per connected account and
build it into tier pricing (see §9).

---

## 2. "Exness API" for chart data

Exness does **not** publish a public REST/WebSocket market-data API for
retail clients (no developer portal found). Exness offers MT4/MT5 (and its own
Exness Terminal / web terminal built on MetaQuotes tech). In practice an
"Exness chart API" means **an Exness MT5 account whose price feed we read**.

Recommended approach: the owner connects **one Exness MT5 account** (a demo
account is enough for data) through MetaApi, and the platform uses it as the
**master data feed** for analysis (candles + live ticks).

Important points:
- **Prices differ between brokers.** Signals computed on Exness prices are
  executed on the customer's broker. Entry/SL/TP must be translated per
  broker (symbol mapping like `XAUUSDm` vs `XAUUSD`, spread, digits, min stop
  distance). We store a per-broker `SymbolMap`.
- **Timeframes:** MT5 natively supports M1, M2, M3, M5, M10, M15, M30, H1, H4,
  H6, H12, D1, W1, MN1 — all timeframes in the spec. **MT4 only has**
  M1, M5, M15, M30, H1, H4, D1, W1, MN. We therefore build every timeframe
  ourselves by **resampling from M1 (and H1 for history)**, so analysis never
  depends on broker TF support.
- History needed: Monthly bias needs years of data ⇒ backfill D1/H1 history
  once, then maintain M1 live.

**Verdict:** Feasible via MetaApi + an owner Exness MT5 account.
**Open question for the owner:** What exactly is the "Exness API" you have —
an MT5 login, an Exness partner/IB API, or a third-party data API? (Affects
§1 cost and data quality.)

---

## 3. Storing broker credentials securely

- Auto-trading needs the **master (trading) password**. The investor password is
  read-only (fine for "signals + monitoring only" customers).
- **Best practice:** do not store the password ourselves at all. Send it once,
  over TLS, straight to MetaApi provisioning, and store only the returned
  `metaapiAccountId`. Never log it; never return it to the frontend.
- If we ever must store it (self-hosted adapter): AES-256-GCM envelope
  encryption, data key per record, master key in a KMS/secret manager (not in
  `.env` on the same box), access limited to the execution worker, full audit
  log of every decrypt.
- Encourage customers to use a **dedicated trading account** (not their main
  account) and show clear consent text before enabling auto-trading.

**Verdict:** Solved by design (zero-knowledge on our side with MetaApi).

---

## 4. Payments in USDT

Candidates: **NOWPayments**, CoinPayments, Cryptomus, BTCPay Server
(self-hosted, crypto-native but USDT support depends on plugins).

NOWPayments facts (nowpayments.io, checked 2026-12-09):
- Invoices + **IPN webhooks** (HMAC-SHA512 signed) to confirm payment.
- **Standard subscriptions:** plan + email; NOWPayments emails a renewal
  invoice each period; the customer pays each one manually.
- **Automatic subscriptions** (via ChangeNOW): customer authorizes once;
  intervals 1/7/30/365 days; $500/day per-customer cap.
- Supports USDT on several networks (TRC20 is the cheapest; promos of zero
  network fee for new partners have run).

Crypto has **no chargebacks and no true auto-debit** in most flows, so the
system must handle: under-payment, over-payment, late payment, wrong network,
and expiry. Subscription state is driven by our own ledger, not the gateway.

**Verdict:** Feasible. Use **NOWPayments** behind a `PaymentGateway`
interface; renewal = new invoice 3 days before expiry + grace period.

---

## 5. Alerts: Telegram + browser push

- **Telegram:** create a bot via @BotFather. Link accounts with a deep link
  `t.me/<bot>?start=<one-time-token>`; the bot stores the `chat_id`. Respect
  rate limits (~30 msgs/sec global, 1 msg/sec per chat) ⇒ send through a queue.
- **Browser push:** Web Push with VAPID keys (`web-push` npm package) + a
  service worker in the Next.js app. Works on Chrome/Edge/Firefox and on iOS
  Safari only for installed PWAs (iOS 16.4+).

**Verdict:** Straightforward. Both go through a `NotificationService` with
channel adapters (later: email, mobile push).

---

## 6. AI explanation of signals

The rule engine decides; the LLM only **explains**. We send the structured
signal (bias per TF, zones, confluences, liquidity targets, RR) as JSON and ask
for a short plain-language explanation. The model must never invent levels: the
prompt is grounded on the JSON and output is checked so that every price it
mentions exists in the input.

Use the Claude API (e.g. Claude Haiku 5.5 for cost, Sonnet 5.5 for quality).
Cache by `signalId`. Budget: one call per signal, not per user.

**Verdict:** Feasible and cheap if generated once per signal.

---

## 7. Turning SMC / Wyckoff into code

Most concepts can be defined deterministically (swing points, BOS/CHoCH,
order blocks / S&D zones, FVG, equal highs/lows, ranges, premium/discount,
deviations, Bollinger range, flips). Some are **discretionary** and need
explicit numeric definitions agreed with the owner before coding:
Wyckoff phases & events, "curved" liquidity, inducement, decisional vs extreme
zones, "advanced"/countertrend order flow.

See **[DETECTION_RULES.md](./DETECTION_RULES.md)** for the full rule set,
parameters, and which items need owner sign-off.

**Verdict:** Feasible, but only with (a) agreed parameters, (b) a backtester,
and (c) owner review of detected structures on real charts before going live.

---

## 8. Legal & regulatory risk (must read)

This is the **largest non-technical risk**. This is not legal advice — a
licensed lawyer in the company's jurisdiction and target markets must review.

- **Auto-execution = portfolio management** in the UK/EU. The FCA classifies
  copy/mirror trading as portfolio management "where no manual input is clear
  from the account holder", and states that client-set limits (risk %, max
  loss) do **not** change this. ESMA takes the same view under MiFID II. This
  requires authorisation.
- **Signals** where the client confirms each trade are generally *not*
  portfolio management, but may still be **investment advice** or
  **reception & transmission of orders** depending on the country.
- **USA:** forex signal/auto-trading for US persons touches CFTC/NFA rules
  (CTA registration). Recommend **blocking US customers** at launch.
- Many countries (e.g. some in Asia) restrict offering leveraged forex
  services to residents.
- Taking crypto payments can trigger AML/KYC duties depending on company
  location.

Mitigations to design in from day one:
1. Geo-restriction (country selection at signup + IP check) and admin
   country allow-list.
2. Strong risk disclaimers, ToS acceptance logged with timestamp/IP/version.
3. "Manual confirm" mode as default; auto-trading is an explicit opt-in with
   a separate consent.
4. Position the product as a **software tool** that executes the customer's
   own configured strategy — but confirm with counsel whether that framing
   holds where you operate.
5. Keep a full audit trail of every signal and every order.

**Open question for the owner:** Where is the company registered and which
countries will you sell to?

---

## 9. Unit economics check

Per customer per month (rough, to validate):
- MetaApi: ~1 connected account per customer (cost to be confirmed; budget a
  few dollars to ~$10+/account/month at small scale).
- AI explanations: shared per signal, not per user ⇒ negligible per user.
- Telegram/Web push: free. Crypto gateway: ~0.5–1% per payment.
- Hosting: VPS/cloud for web, API, workers, MySQL, Redis.

$49 for 5 pairs leaves margin, **if** MetaApi cost per account is confirmed.
Limit "max connected broker accounts per user" per tier to control cost.

---

## 10. Gaps and risks summary

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | Regulatory (auto-trading = portfolio management) | **High** | Legal review, geo-block, manual-confirm default, disclaimers |
| R2 | Strategy unprofitable / unvalidated | **High** | Backtest + 1–3 months paper/demo forward test before selling auto-trading |
| R3 | Discretionary concepts not codeable as described | Medium | Numeric definitions signed off by owner (DETECTION_RULES.md) |
| R4 | MetaApi / MetaQuotes dependency | Medium | `BrokerGateway` adapter; self-hosted fallback later |
| R5 | Price differences between Exness feed and customer broker | Medium | Per-broker symbol map, re-validate entry vs live price, spread filter |
| R6 | 50% partial close impossible on 0.01 lot | Low | If lot < 2× min lot, skip partial and only move SL to BE at 1:2 |
| R7 | Credential leakage | Medium | Never store passwords (MetaApi), secrets in vault, audit log |
| R8 | Crypto payment edge cases | Low | Own ledger, grace period, admin manual override |

## Sources
- [MetaApi.cloud – pricing and features](https://metaapi.cloud/)
- [MetaApi client docs](https://metaapi.cloud/docs/client/)
- [FCA – Copy trading](https://fca.org.uk/firms/copy-trading)
- [ESMA Supervisory Briefing on Copy Trading (ESMA35-42-1428)](https://www.esma.europa.eu/sites/default/files/2023-03/ESMA35-42-1428_Supervisory_Briefing_on_Copy_Trading.pdf)
- [NOWPayments – Standard vs Automatic subscriptions](https://nowpayments.io/blog/standard-vs-automatic-crypto-subscriptions)
- [NOWPayments – API](https://nowpayments.io/api)
- [mt5linux (Linux wrapper for MetaTrader5 Python)](https://pypi.org/project/mt5linux/)
- [mt5-remote](https://pypi.org/project/mt5-remote/)
- [Finance Magnates – MetaQuotes blocks third-party add-on](https://www.financemagnates.com/forex/technology/3rd-party-developer-gets-red-card-as-metaquotes-re-acts/)
- [Finance Magnates – Exness and MetaQuotes WebTerminal](https://www.financemagnates.com/forex/brokers/exness-taps-metaquotes-for-mt4-webterminal/)
