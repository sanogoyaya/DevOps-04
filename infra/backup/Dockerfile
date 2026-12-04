FROM postgres:16-alpine
RUN apk add --no-cache openssl curl \
 && curl -fsSL https://dl.min.io/client/mc/release/linux-amd64/mc -o /usr/local/bin/mc \
 && chmod +x /usr/local/bin/mc \
 && adduser -D -u 10001 backup
COPY --chmod=755 backup.sh restore.sh /usr/local/bin/
USER 10001
ENV HOME=/home/backup
ENTRYPOINT ["/usr/local/bin/backup.sh"]
