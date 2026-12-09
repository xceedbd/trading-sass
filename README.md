# Trading SaaS

Smart-Money / Wyckoff chart analysis, signals (entry zone, entry, SL, TP) for
scalp, day and swing trading, with manual and automatic execution on
customers' own MT4/MT5 accounts.

**Status:** foundation in progress (monorepo scaffolded, see `docs/FEATURES.md`).

## Getting started
```
corepack enable        # pnpm 10
pnpm install
cp .env.example .env
pnpm services:up       # MySQL 8 + Redis 7 in Docker (waits until healthy)
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

### Local services (Docker)
| Service | Port | Credentials / notes |
|---|---|---|
| MySQL 8.4 | 3306 | db `trading_sass`, user `trading` / `trading` (root: `root`). Also creates `trading_sass_shadow` (Prisma migrate) and `trading_sass_test` (integration tests). UTC, utf8mb4. |
| Redis 7.4 | 6379 | AOF on, `maxmemory-policy noeviction` (required by BullMQ) |

`pnpm services:down` stops them; `docker compose down -v` also deletes the data.
Ports can be changed with `MYSQL_PORT` / `REDIS_PORT` in `.env`.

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
