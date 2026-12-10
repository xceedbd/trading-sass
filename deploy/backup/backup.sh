#!/usr/bin/env bash
# One consistent dump of the app database, gzip'd, then dumps older than
# BACKUP_KEEP_DAYS pruned (only files matching this script's own name pattern).
set -euo pipefail
: "${MYSQL_DATABASE:?}" "${MYSQL_HOST:?}" "${MYSQL_USER:?}" "${MYSQL_PASSWORD:?}"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file="/backups/${MYSQL_DATABASE}-${stamp}.sql.gz"
tmp="${file}.partial"
MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -h "$MYSQL_HOST" -u "$MYSQL_USER" \
  --single-transaction --quick --routines --triggers --no-tablespaces \
  "$MYSQL_DATABASE" | gzip -9 > "$tmp"
mv "$tmp" "$file"
find /backups -maxdepth 1 -type f -name "${MYSQL_DATABASE}-*.sql.gz" \
  -mtime +"${BACKUP_KEEP_DAYS:-14}" -print -delete
echo "backup written: $file ($(du -h "$file" | cut -f1))"
