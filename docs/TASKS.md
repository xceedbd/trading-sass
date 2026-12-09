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
