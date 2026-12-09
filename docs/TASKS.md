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
