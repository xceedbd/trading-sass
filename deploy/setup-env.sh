#!/usr/bin/env bash
# Creates deploy/.env from .env.production.example with fresh random secrets.
# Usage (in deploy/): ./setup-env.sh <app domain> <api domain> <email>
# Example: ./setup-env.sh trading.hrdesk.app apitrading.hrdesk.app ops@example.com
# Refuses to overwrite an existing file (it holds the encryption key).
#
# Shared compose file + existing MySQL (deploy/shared): set
#   OUT=/path/to/trading-sass.env MYSQL_HOST=<your mysql service> REDIS_HOST=trading-redis
# and the script also writes <OUT dir>/trading-sass-create-db.sql to run once
# in your MySQL container (creates the database and its own user).
set -euo pipefail
cd "$(dirname "$0")"
app="${1:?app domain}"; api="${2:?api domain}"; email="${3:?email}"
out="${OUT:-.env}"; mysql_host="${MYSQL_HOST:-mysql}"; redis_host="${REDIS_HOST:-redis}"
# Own DB user in a shared MySQL, so it never clashes with another app's user.
db_user=trading; [ -n "${OUT:-}" ] && db_user=trading_sass
[ -e "$out" ] && { echo "$out already exists; not touching it." >&2; exit 1; }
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
  -e "s#^DATABASE_URL=.*#DATABASE_URL=mysql://${db_user}:${mysql_pw}@${mysql_host}:3306/trading_sass#" \
  -e "s#^REDIS_PASSWORD=.*#REDIS_PASSWORD=${redis_pw}#" \
  -e "s#^REDIS_URL=.*#REDIS_URL=redis://:${redis_pw}@${redis_host}:6379#" \
  -e "s#^JWT_ACCESS_SECRET=.*#JWT_ACCESS_SECRET=$(hex 32)#" \
  -e "s#^AUTH_TOKEN_SECRET=.*#AUTH_TOKEN_SECRET=$(hex 32)#" \
  -e "s#^ENCRYPTION_KEY=.*#ENCRYPTION_KEY=$(hex 32)#" \
  -e "s#^VAPID_SUBJECT=.*#VAPID_SUBJECT=mailto:${email}#" \
  -e "s#^SEED_ADMIN_EMAIL=.*#SEED_ADMIN_EMAIL=${email}#" \
  .env.production.example > "$out"
chmod 600 "$out"
echo "Wrote $out (secrets generated). Back up ENCRYPTION_KEY somewhere safe."
if [ -n "${OUT:-}" ]; then
  sql="$(dirname "$out")/trading-sass-create-db.sql"
  umask 077
  cat > "$sql" <<SQL
CREATE DATABASE IF NOT EXISTS trading_sass CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${db_user}'@'%' IDENTIFIED BY '${mysql_pw}';
GRANT ALL PRIVILEGES ON trading_sass.* TO '${db_user}'@'%';
FLUSH PRIVILEGES;
SQL
  echo "Wrote $sql: run it once as MySQL root, then delete it."
fi
