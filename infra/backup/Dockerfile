# Backup job image: pg_dump/psql (postgres 16), openssl, and rclone to talk to MinIO / S3.
# rclone replaces the MinIO client (mc): MinIO archived mc and no longer serves its binaries.
FROM postgres:16-alpine
RUN apk add --no-cache openssl rclone \
 && adduser -D -u 10001 backup
COPY --chmod=755 backup.sh restore.sh /usr/local/bin/
USER 10001
ENV HOME=/home/backup
ENTRYPOINT ["/usr/local/bin/backup.sh"]
