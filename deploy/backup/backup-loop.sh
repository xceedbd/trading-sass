#!/usr/bin/env bash
# Runs backup.sh once a day at BACKUP_HOUR_UTC (no cron needed in the container).
set -uo pipefail
hour="${BACKUP_HOUR_UTC:-2}"
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "today ${hour}:00" +%s)
  if [ "$next" -le "$now" ]; then next=$(date -u -d "tomorrow ${hour}:00" +%s); fi
  sleep $((next - now))
  bash /backup/backup.sh || echo "backup FAILED" >&2
done
