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

# rclone remote "store", configured from the environment only (no config file).
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_STORE_TYPE=s3
export RCLONE_CONFIG_STORE_PROVIDER=Minio
export RCLONE_CONFIG_STORE_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_STORE_ACCESS_KEY_ID="$S3_ACCESS_KEY"
export RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY="$S3_SECRET_KEY"

rclone mkdir "store:$S3_BUCKET"   # creates the bucket if it does not exist

for entry in $DATABASES; do
  name="${entry%%|*}"
  url="${entry#*|}"
  file="$WORK/${name}-${STAMP}.sql.gz.enc"
  echo "[backup] dumping $name"
  pg_dump --no-owner --format=plain "$url" | gzip -9 \
    | openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -out "$file"
  rclone copy "$file" "store:$S3_BUCKET/$name/"
  echo "[backup] $name uploaded ($(du -h "$file" | cut -f1))"
done

echo "[backup] removing backups older than ${RETENTION_DAYS} days"
rclone delete --min-age "${RETENTION_DAYS}d" "store:$S3_BUCKET/" || true
echo "[backup] done $STAMP"
