# Trading SaaS

Smart-Money / Wyckoff chart analysis, signals (entry zone, entry, SL, TP) for
scalp, day and swing trading, with manual and automatic execution on
customers' own MT4/MT5 accounts.

**Status:** foundation in progress (monorepo scaffolded, see `docs/FEATURES.md`).

## Getting started
```
corepack enable        # pnpm 10
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

## Docs
- [Product spec](docs/SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Analysis engine rules](docs/DETECTION_RULES.md)
- [Feasibility research & risks](docs/RESEARCH.md)
- [Feature tracker](docs/FEATURES.md)
- [Task log](docs/TASKS.md)
- [Database schema](packages/database/prisma/schema.prisma)
- [Instructions for Claude Code](CLAUDE.md)

## Stack
Next.js · TypeScript · Tailwind CSS · Node.js · Express · Prisma · MySQL ·
BullMQ/Redis · MetaApi · NOWPayments (USDT) · Telegram · Web Push · Claude API
