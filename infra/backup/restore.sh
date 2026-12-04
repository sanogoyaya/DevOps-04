#!/bin/sh
# Restore one database from MinIO.
# Usage: restore.sh <name> <target_db_url> [backup_file_name|latest]
# Example: restore.sh payment postgresql://payment:pw@localhost:5434/payment_restore latest
set -eu
NAME="$1"; TARGET="$2"; WHICH="${3:-latest}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

# rclone remote "store", configured from the environment only (no config file).
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_STORE_TYPE=s3
export RCLONE_CONFIG_STORE_PROVIDER=Minio
export RCLONE_CONFIG_STORE_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_STORE_ACCESS_KEY_ID="$S3_ACCESS_KEY"
export RCLONE_CONFIG_STORE_SECRET_ACCESS_KEY="$S3_SECRET_KEY"

if [ "$WHICH" = "latest" ]; then
  # File names contain a UTC timestamp, so the last one in sorted order is the newest.
  WHICH="$(rclone lsf --files-only "store:$S3_BUCKET/$NAME/" | sort | tail -n 1)"
fi
[ -n "$WHICH" ] || { echo "no backup found for $NAME"; exit 1; }

echo "[restore] $NAME <- $WHICH"
rclone copyto "store:$S3_BUCKET/$NAME/$WHICH" "$WORK/dump.enc"
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$WORK/dump.enc" \
  | gunzip | psql --set ON_ERROR_STOP=1 "$TARGET"
echo "[restore] done. Check: psql \"$TARGET\" -c 'select count(*) from payments;'"
