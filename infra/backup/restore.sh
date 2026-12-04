#!/bin/sh
# Restore one database from MinIO.
# Usage: restore.sh <name> <target_db_url> [backup_file_name|latest]
# Example: restore.sh payment postgresql://payment:pw@localhost:5434/payment_restore latest
set -eu
NAME="$1"; TARGET="$2"; WHICH="${3:-latest}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

mc alias set store "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
if [ "$WHICH" = "latest" ]; then
  WHICH="$(mc ls "store/$S3_BUCKET/$NAME/" | awk '{print $NF}' | sort | tail -n 1)"
fi
[ -n "$WHICH" ] || { echo "no backup found for $NAME"; exit 1; }

echo "[restore] $NAME <- $WHICH"
mc cp --quiet "store/$S3_BUCKET/$NAME/$WHICH" "$WORK/dump.enc"
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$WORK/dump.enc" \
  | gunzip | psql --set ON_ERROR_STOP=1 "$TARGET"
echo "[restore] done. Check: psql \"$TARGET\" -c 'select count(*) from payments;'"
