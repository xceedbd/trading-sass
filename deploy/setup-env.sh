#!/usr/bin/env bash
# Creates deploy/.env from .env.production.example with fresh random secrets.
# Usage (in deploy/): ./setup-env.sh <app domain> <api domain> <email>
# Example: ./setup-env.sh trading.hrdesk.app apitrading.hrdesk.app ops@example.com
# Refuses to overwrite an existing .env (it holds the encryption key).
set -euo pipefail
cd "$(dirname "$0")"
app="${1:?app domain}"; api="${2:?api domain}"; email="${3:?email}"
[ -e .env ] && { echo ".env already exists; not touching it." >&2; exit 1; }
hex() { openssl rand -hex "$1"; }
mysql_pw=$(hex 24); redis_pw=$(hex 24)
sed \
  -e "s#^APP_DOMAIN=.*#APP_DOMAIN=${app}#" \
  -e "s#^API_DOMAIN=.*#API_DOMAIN=${api}#" \
  -e "s#^ACME_EMAIL=.*#ACME_EMAIL=${email}#" \
  -e "s#^API_BASE_URL=.*#API_BASE_URL=https://${api}#" \
  -e "s#^API_PUBLIC_URL=.*#API_PUBLIC_URL=https://${api}/api/v1#" \
  -e "s#^WEB_BASE_URL=.*#WEB_BASE_URL=https://${app}#" \
  -e "s#^CORS_ORIGINS=.*#CORS_ORIGINS=https://${app}#" \
  -e "s#^MYSQL_PASSWORD=.*#MYSQL_PASSWORD=${mysql_pw}#" \
  -e "s#^MYSQL_ROOT_PASSWORD=.*#MYSQL_ROOT_PASSWORD=$(hex 24)#" \
  -e "s#^DATABASE_URL=.*#DATABASE_URL=mysql://trading:${mysql_pw}@mysql:3306/trading_sass#" \
  -e "s#^REDIS_PASSWORD=.*#REDIS_PASSWORD=${redis_pw}#" \
  -e "s#^REDIS_URL=.*#REDIS_URL=redis://:${redis_pw}@redis:6379#" \
  -e "s#^JWT_ACCESS_SECRET=.*#JWT_ACCESS_SECRET=$(hex 32)#" \
  -e "s#^AUTH_TOKEN_SECRET=.*#AUTH_TOKEN_SECRET=$(hex 32)#" \
  -e "s#^ENCRYPTION_KEY=.*#ENCRYPTION_KEY=$(hex 32)#" \
  -e "s#^VAPID_SUBJECT=.*#VAPID_SUBJECT=mailto:${email}#" \
  -e "s#^SEED_ADMIN_EMAIL=.*#SEED_ADMIN_EMAIL=${email}#" \
  .env.production.example > .env
chmod 600 .env
echo "Wrote deploy/.env (secrets generated). Back up ENCRYPTION_KEY somewhere safe."
