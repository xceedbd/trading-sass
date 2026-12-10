#!/usr/bin/env bash
# Restore a dump into the running stack. Replaces the app database's data.
# Usage (from deploy/): ./backup/restore.sh backups/trading_sass-20261210T020000Z.sql.gz
set -euo pipefail
dump="${1:?usage: restore.sh <backup.sql.gz>}"
set -a; . ./.env; set +a
read -r -p "Restore ${dump} into ${MYSQL_DATABASE:-trading_sass}? This replaces all data. Type yes: " ok
[ "$ok" = "yes" ] || { echo "aborted"; exit 1; }
docker compose -f compose.prod.yml stop api worker
gunzip -c "$dump" | docker compose -f compose.prod.yml exec -T -e MYSQL_PWD="$MYSQL_PASSWORD" \
  mysql mysql -u "${MYSQL_USER:-trading}" "${MYSQL_DATABASE:-trading_sass}"
docker compose -f compose.prod.yml start api worker
echo "restored ${dump}"
