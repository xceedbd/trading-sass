# Security Review (F-044)

Review date: 2026-12-10. Scope: the whole monorepo at the end of F-043
(apps/api, apps/worker, apps/web, all packages, CI). Method: OWASP Top 10
(2021) and OWASP ASVS L1 checklist against the code, `pnpm audit`, a secrets
scan of the tracked files, and a read of every auth, money and trading path.

Re-run this review before launch (F-046/F-047) and after any change to auth,
billing, broker or trading code.

## Summary

| Area | Result |
| --- | --- |
| Dependencies | 2 high advisories found (transitive `ws`, `effect`) and fixed with pnpm overrides. CI now fails on new high/critical advisories. |
| Secrets in repo | None found. `.env` is ignored; only `.env.example` with placeholders is tracked. |
| Authentication | Good. argon2id, timing-safe dummy verify, short-lived HS256 JWT (algorithm pinned), refresh cookie httpOnly + SameSite=strict + path-scoped, rotation, sessions revoked on password reset. |
| Brute force | **Fixed:** turning on auto trading (2FA code) and connecting a broker (broker password) were only under the general limit (300/min). They now share the strict credential limit with login and 2FA. |
| Access control | Good. Every customer query is scoped by `userId`; admin routes guarded per route; 404 (not 403) for other users' resources. |
| Web headers | **Fixed:** the Next.js app sent no security headers. It now sends frame-ancestors/X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, HSTS. |
| Logging | Good. pino redacts passwords, tokens, secrets, auth headers and cookies; request bodies are never logged; gateways log status codes, not payloads. |
| Webhooks | Good. NOWPayments IPN HMAC-SHA512 with timing-safe compare + idempotency key; Telegram webhook secret header timing-safe; metrics bearer timing-safe. |

## Findings and status

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| S-1 | High (dependency) | `ws` 8.21 via `socket.io-client` (GHSA-37g9-w4hg-h9qr, memory DoS). | Fixed: override `ws >= 8.23.0`. |
| S-2 | High (dependency) | `effect` 3.20 via Prisma config (GHSA-7589-6fvf-x4pw, ReDoS). Build-time only, never sees user input. | Fixed: override `effect >= 3.22.1`. |
| S-3 | Medium | `PUT /broker-accounts/:id/auto-trading` checks a 6-digit TOTP code but only the general per-IP limit (300/min) applied. A stolen access token could guess codes. | Fixed: `RateLimiterFactory.credentials()` (one shared `rl:auth:` counter) on this route and on `POST /broker-accounts`. Test: `credential-limit.test.ts`. |
| S-4 | Low | Web app sent no clickjacking / sniffing / referrer headers. | Fixed in `apps/web/next.config.ts`. E2E checks them. |
| S-5 | Low | No automated dependency check. | Fixed: `pnpm audit --audit-level=high` step in CI. |
| S-6 | Low (accepted) | Access tokens are stateless for up to `JWT_ACCESS_TTL` (15 min): after logout, suspension or password reset an already issued token works until it expires, and an open Socket.IO connection stays open. Refresh is refused at once. | Accepted for launch. Option later: check `sessionId` against a Redis revocation set in `AuthGuard` and disconnect sockets on suspend. |
| S-7 | Low (open) | Login limit is per IP only (20 per 15 min). A distributed attack against one account is not throttled per account. | Open. Recommend a per-email failure counter in Redis with a short lockout before launch. |
| S-8 | Info (open) | No strict script CSP on the web app: Next.js inlines bootstrap scripts, so `script-src` needs per-request nonces via middleware. | Open, F-046: add nonce CSP when the production hosting is fixed. |
| S-9 | Info (open) | The access token lives in memory only (good against XSS theft persisting), but any XSS could still act as the user while the page is open. React escapes output and the code has no `dangerouslySetInnerHTML`. | Monitor. Keep `dangerouslySetInnerHTML` out of new code. |

## OWASP Top 10 (2021) checklist

| Item | Where it is handled |
| --- | --- |
| A01 Broken access control | `AuthGuard.authenticate` + `requireRole`; repositories filter by `userId`; signals/candles scoped by plan; admin guards per route. |
| A02 Cryptographic failures | argon2id passwords; AES-256-GCM `SecretBox` for TOTP seeds and bot tokens (`ENCRYPTION_KEY`); HMAC-hashed email/reset tokens; TLS terminated at the proxy (F-046), HSTS on web. Broker passwords never stored (sent to MetaApi only). |
| A03 Injection | Prisma only (the one raw query is the constant `SELECT 1` health check); zod on every body/query/param; LLM output passed through `PriceGuard`; no shell or eval. |
| A04 Insecure design | Live trading off (`ALLOW_LIVE_TRADING=false`), auto trading needs 2FA + risk acceptance, kill switch fails closed, orders never retried blind, idempotency keys on trades/webhooks/signals. |
| A05 Security misconfiguration | helmet on API, `x-powered-by` off on both apps, CORS allow-list with credentials, 1 MB body limit, error handler hides 5xx details, config validated at boot (secrets ≥ 32 chars). |
| A06 Vulnerable components | `pnpm audit` in CI; overrides documented in `package.json`. |
| A07 Identification and auth failures | Credential rate limit, TOTP with replay protection (`twoFactorLastStep`), refresh rotation, session revoke on reset/suspend, email verification. See S-6, S-7. |
| A08 Software and data integrity | Webhook signatures + idempotency; lockfile with `--frozen-lockfile` in CI; `onlyBuiltDependencies` allow-list for install scripts. |
| A09 Logging and monitoring failures | pino with redaction, request ids, audit log (F-042), system alerts and metrics (F-043). |
| A10 SSRF | Outbound hosts are fixed in config (MetaApi, NOWPayments, Telegram, Anthropic); no user-supplied URLs are fetched. Push endpoints come from the browser's push service and are sent by `web-push` only. |

## How to fix a future audit failure

1. `pnpm audit` and read the advisory path.
2. Prefer upgrading the direct dependency. If the fix is only in a transitive
   package, add a range override under `pnpm.overrides` in the root
   `package.json` (e.g. `"ws@>=8.0.0 <8.23.0": "^8.23.0"`), `pnpm install`,
   then run the full checks.
3. Remove the override once the direct dependency ships the fix.
