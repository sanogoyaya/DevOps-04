# RecettePay API gateway: NGINX with JWT check (auth_request) and rate limiting.
# nginx-unprivileged runs as a non-root user (uid 101) and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.30-alpine

# Upstream addresses; override them per environment (Kubernetes needs full DNS names,
# e.g. ACCOUNT_UPSTREAM=account.staging.svc.cluster.local:3001).
# NGINX_ENTRYPOINT_LOCAL_RESOLVERS makes the entrypoint fill NGINX_LOCAL_RESOLVERS from /etc/resolv.conf.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    ACCOUNT_UPSTREAM=account:3001 \
    PAYMENT_UPSTREAM=payment:3002 \
    CONTRACT_UPSTREAM=contract:3003 \
    NOTIFICATION_UPSTREAM=notification:3004

# Apply Alpine security patches released after the base image was built (Trivy fails on CRITICAL),
# then drop back to the image's non-root user (uid 101).
USER root
RUN apk upgrade --no-cache
USER 101

COPY proxy-headers.conf /etc/nginx/snippets/proxy-headers.conf
COPY default.conf.template /etc/nginx/templates/default.conf.template

EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health > /dev/null || exit 1
