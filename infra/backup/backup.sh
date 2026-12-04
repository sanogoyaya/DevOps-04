#!/bin/sh
# Daily backup of the 4 PostgreSQL databases -> encrypted -> MinIO (S3).
# Required env: DATABASES ("name|url name|url ..."), BACKUP_PASSPHRASE,
#               S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET
# Optional:     RETENTION_DAYS (default 30)
set -eu
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mc alias set store "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
mc mb --ignore-existing "store/$S3_BUCKET" >/dev/null

for entry in $DATABASES; do
  name="${entry%%|*}"
  url="${entry#*|}"
  file="$WORK/${name}-${STAMP}.sql.gz.enc"
  echo "[backup] dumping $name"
  pg_dump --no-owner --format=plain "$url" | gzip -9 \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$file"
  mc cp --quiet "$file" "store/$S3_BUCKET/$name/"
  echo "[backup] $name uploaded ($(du -h "$file" | cut -f1))"
done

echo "[backup] removing backups older than ${RETENTION_DAYS} days"
mc rm --recursive --force --older-than "${RETENTION_DAYS}d" "store/$S3_BUCKET/" || true
echo "[backup] done $STAMP"
