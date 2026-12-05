# Backup and restore procedure (Member 2)

Targets: RPO 24 h (lose at most one day), RTO < 2 h.

## Backup (automatic)
- CronJob `db-backup` runs every day at 02:00 (`cronjob.yaml`).
- Each database is dumped with `pg_dump`, compressed (gzip), encrypted
  (AES-256, `openssl -pbkdf2`) and uploaded to MinIO, bucket
  `recettepay-backups/<db>/<db>-<date>.sql.gz.enc`.
- Files older than 30 days are deleted.

Run one by hand: `kubectl create job --from=cronjob/db-backup manual-backup -n staging`

## Test locally (Docker Compose)
Needs `pg_dump`, `openssl` and [rclone](https://rclone.org/install/) on your machine
(the scripts talk to MinIO through rclone; no rclone config file is needed).
```bash
docker compose -f infra/docker-compose.payment.yml up -d postgres-payment minio
export S3_ENDPOINT=http://localhost:9000 S3_ACCESS_KEY=minioadmin S3_SECRET_KEY=minioadmin
export S3_BUCKET=recettepay-backups BACKUP_PASSPHRASE=test
export DATABASES="payment|postgresql://payment:payment@localhost:5434/payment"
./infra/backup/backup.sh
```

## Restore (monthly test on staging)
1. Create an empty database: `createdb -h localhost -p 5434 -U payment payment_restore`
2. `./infra/backup/restore.sh payment postgresql://payment:payment@localhost:5434/payment_restore latest`
3. Check the data: `psql ... -c "select count(*) from payments;"` and compare with the source.
4. Write the date, duration and result in the restore log below.

| Date | Database | Duration | Result |
|---|---|---|---|
| | payment | | |
