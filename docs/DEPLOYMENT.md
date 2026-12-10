# Deployment (F-046)

Production runs as Docker containers on one Linux server (VPS) behind Caddy,
which gets and renews HTTPS certificates automatically. The same images can
move to a managed cloud later without code changes.

```
Internet ─▶ Caddy :443 ─┬─▶ web    (Next.js, app domain)
                        └─▶ api    (Express + Socket.IO, api domain)
             worker (BullMQ)    mysql 8.4    redis 7.4    backup (nightly dump)
```

## What is in the repo

| File | Purpose |
| --- | --- |
| `Dockerfile` | One multi-stage file with targets `api`, `worker`, `web`, `migrate`. Non-root, Node 22, `pnpm deploy` production trees, Next.js standalone output. |
| `.dockerignore` | Keeps `.env`, `.git`, build output and docs out of the build context. |
| `deploy/compose.prod.yml` | The production stack (Compose project `trading-sass-prod`). Only Caddy publishes ports; MySQL and Redis stay on the private network; Redis needs a password. |
| `deploy/Caddyfile` | HTTPS for `APP_DOMAIN` and `API_DOMAIN`; WebSockets pass through. |
| `deploy/.env.production.example` | Every production setting, with comments. |
| `deploy/backup/*.sh` | Nightly `mysqldump` (gzip, keeps 14 days) and a restore script. |
| `.github/workflows/release.yml` | Builds the four images on each push to `main` and pushes them to Docker Hub when `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN` secrets exist, otherwise to GHCR (`trading-sass-<target>:<sha>` and `:latest`). PRs that touch the images only build them. Optional deploy job over SSH. |

## Owner checklist (one time)

1. **Server:** an Ubuntu 24.04 VPS with at least 4 GB RAM and 2 vCPU (e.g.
   Hetzner CX32 or DigitalOcean 4 GB). Install Docker Engine + Compose plugin.
   Open only ports 22, 80 and 443 in the firewall.
2. **Domains:** two DNS `A` records pointing at the server, e.g.
   `app.yourdomain.com` and `api.yourdomain.com`.
3. **GitHub settings** (repository → Settings):
   - Variables: `NEXT_PUBLIC_API_URL` = `https://api.yourdomain.com/api/v1`
     (it is built into the web image, so set it before the first release build).
   - For automatic deploys (optional): variables `DEPLOY_HOST`, `DEPLOY_USER`,
     `DEPLOY_DIR`; secrets `DEPLOY_SSH_KEY` (private key of a deploy user on
     the server) and `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan <host>` output).
4. **Registry access on the server:** the images are private. Create a GitHub
   token with `read:packages` and run `docker login ghcr.io -u <user>` once.
5. **Config:** copy `deploy/` to the server (e.g. `/opt/trading-sass/deploy`),
   then `cp .env.production.example .env`, `chmod 600 .env`, and fill in
   every value. Generate each secret with `openssl rand -hex 32`. Keep a copy
   of `ENCRYPTION_KEY` somewhere safe: without it stored 2FA secrets and bot
   tokens can't be read.
6. **First start:**
   ```
   docker compose -f compose.prod.yml pull
   docker compose -f compose.prod.yml up -d mysql redis
   docker compose -f compose.prod.yml run --rm migrate
   docker compose -f compose.prod.yml run --rm migrate prisma db seed   # prints admin password if SEED_ADMIN_PASSWORD is empty
   docker compose -f compose.prod.yml up -d
   ```
7. **After start:** set the Telegram webhook to
   `https://api.yourdomain.com/api/v1/notifications/telegram/webhook` with the
   `TELEGRAM_WEBHOOK_SECRET`; set the NOWPayments IPN URL; sign in as admin and
   change the password; turn on 2FA.

## Variant: server already runs nginx

When ports 80/443 belong to an existing nginx (the owner's VPS, decided
2026-12-10), skip Caddy and let nginx proxy to the containers:

- `deploy/compose.nginx.yml` (use it with `-f compose.prod.yml -f compose.nginx.yml`)
  does not start Caddy and publishes web on `127.0.0.1:3100` and api on
  `127.0.0.1:4100`. Change them with `WEB_HOST_PORT` / `API_HOST_PORT`.
- `deploy/nginx/trading-sass.conf` is the nginx site for
  `trading.hrdesk.app` and `apitrading.hrdesk.app`, with WebSocket upgrade for
  `/api/v1/live`. `certbot --nginx -d trading.hrdesk.app -d apitrading.hrdesk.app`
  adds HTTPS and renewal.
- `deploy/setup-env.sh <app domain> <api domain> <email>` writes `deploy/.env`
  with fresh secrets (and refuses to overwrite an existing one).
- The release workflow builds the web image for `https://apitrading.hrdesk.app/api/v1`
  unless the `NEXT_PUBLIC_API_URL` repository variable says otherwise.

## Variant: shared compose file + HestiaCP (the owner's VPS)

The owner's VPS runs several apps from one shared `docker-compose.yml`, with
MySQL already in Docker, and HestiaCP manages nginx + Let's Encrypt. CI builds
images to Docker Hub and deploys over SSH. Trading SaaS joins that setup:

1. **GitHub secrets** (repository → Settings → Secrets and variables → Actions):
   `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` (a Docker Hub access token),
   `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`. **Variables:** `DEPLOY_HOST`,
   `DEPLOY_USER`, `DEPLOY_DIR` (folder of the shared compose file),
   `DEPLOY_COMPOSE_FILE` (its file name, e.g. `docker-compose.yml`), optional
   `DEPLOY_PORT`. With these set, every merge to `main` pushes four images to
   Docker Hub and runs on the server: pull the trading-* services, run
   migrations, `up -d` them. Other apps in the file are not touched.
2. **Compose:** paste `deploy/shared/docker-compose.trading.yml` under
   `services:` in the shared file (images `ghcr.io/xceedbd/trading-sass-*`, private; env
   `./trading.env`; it adds `trading-web` on 127.0.0.1:5180, `trading-api` on
   127.0.0.1:5181, `trading-worker`, `trading-migrate` and its own
   password-protected `trading-redis` with data in `./trading_redis`).
3. **Settings + database:** from a checkout of `deploy/`, run
   `OUT=<compose dir>/trading.env MYSQL_HOST=db REDIS_HOST=trading-redis ./setup-env.sh trading.hrdesk.app apitrading.hrdesk.app <email>`.
   It also writes `trading-sass-create-db.sql` (database `trading_sass` and its
   own user `trading_sass`); run it once as MySQL root, then delete it.
4. **HestiaCP:** copy `deploy/shared/hestia/trading-web.{tpl,stpl}` and
   `trading-api.{tpl,stpl}` to `/usr/local/hestia/data/templates/web/nginx/`.
   In the panel, add the two web domains, set NGINX proxy template
   `trading-web` (app domain) and `trading-api` (API domain), and enable
   Let's Encrypt.
5. **First start:** `docker compose run --rm trading-migrate`, then
   `docker compose run --rm trading-migrate prisma db seed` (prints the admin
   password once), then `docker compose up -d trading-redis trading-api trading-worker trading-web`.

Backups in this variant come from the owner's existing MySQL backup routine;
`deploy/backup/backup.sh` can also be run against the shared MySQL.

### Memory on a shared server

The owner's VPS (8 GB) already ran at ~7.3 GB from other apps, and starting
the trading stack pushed it out of memory (2026-12-10). The snippet now caps
each service (`mem_limit` + `NODE_OPTIONS=--max-old-space-size`), about 1.2 GB
total. Also add a swap file so a spike slows the server instead of freezing it:
`fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile`
and add `/swapfile none swap sw 0 0` to `/etc/fstab`. Start services one at a
time (api, then web, then worker) and watch `free -h`. If memory is still
short, upgrade the VPS or move an app off it.

## Every release

Merging to `main` builds new images. Then either the deploy job runs (if
configured) or, on the server:

```
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=<commit sha>/" .env
docker compose -f compose.prod.yml pull
docker compose -f compose.prod.yml run --rm migrate
docker compose -f compose.prod.yml up -d --remove-orphans
```

Roll back by setting `IMAGE_TAG` to the previous SHA and running `up -d`
again. Migrations only move forward, so a rollback across a schema change
needs a restore (below) or a new fix-forward migration.

## Backups and restore

- The `backup` service writes `deploy/backups/<db>-<UTC time>.sql.gz` every
  day at `BACKUP_HOUR_UTC` and deletes dumps older than `BACKUP_KEEP_DAYS`.
- Copy that folder off the server too (e.g. a nightly `rclone sync` to
  object storage, or the VPS provider's snapshot backups). A backup that only
  lives on the same disk is not a backup.
- Run one now: `docker compose -f compose.prod.yml exec backup bash /backup/backup.sh`
- Restore: `./backup/restore.sh backups/<file>.sql.gz` (asks for `yes`, stops
  api + worker, loads the dump, starts them again). Test a restore before
  launch.

## Checks after a deploy

- `https://api.yourdomain.com/api/v1/health` shows database and redis `up`.
- Admin dashboard → System health is green (worker heartbeat, queues, feed).
- `docker compose -f compose.prod.yml ps` shows api/web healthy.
- Logs: `docker compose -f compose.prod.yml logs -f api worker` (pino JSON,
  secrets redacted; files rotate at 20 MB × 5).

## Still open before go-live

- Real-money trading stays off (`ALLOW_LIVE_TRADING=false`) until the owner
  signs off after the forward test (F-047).
- Security follow-ups S-7 (per-account login lockout) and S-8 (nonce CSP) in
  `docs/SECURITY_REVIEW.md`.
- Legal pages and geo-blocking (F-045) need lawyer-approved texts.

## Local test of the production stack

The stack was tested end to end with `APP_DOMAIN=app.localhost` and
`API_DOMAIN=api.localhost` (Caddy issues local certificates for `.localhost`):
migrate, seed, admin login over HTTPS with a `Secure` cookie, worker jobs and
a backup all worked. To repeat it, build the images with
`docker build --target <t> -t local/trading-sass-<t>:smoke .`, set
`IMAGE_REGISTRY=local` and `IMAGE_TAG=smoke` in a scratch `.env`, and use
`curl --resolve api.localhost:443:127.0.0.1 -k`.
