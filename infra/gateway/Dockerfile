# RecettePay API gateway: NGINX with JWT check (auth_request) and rate limiting.
# Runs as the non-root "nginx" user (uid 101) and listens on 8080.
#
# Based on the official nginx image rather than nginxinc/nginx-unprivileged: the unprivileged image
# lags behind security releases (it was still on 1.30.6 when 1.30.7 fixed CVE-2026-123633).
# The RUN step below applies the same non-root changes nginx-unprivileged makes.
FROM nginx:1.31-alpine

# Upstream addresses; override them per environment (Kubernetes needs full DNS names,
# e.g. ACCOUNT_UPSTREAM=account.staging.svc.cluster.local:3001).
# NGINX_ENTRYPOINT_LOCAL_RESOLVERS makes the entrypoint fill NGINX_LOCAL_RESOLVERS from /etc/resolv.conf.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    ACCOUNT_UPSTREAM=account:3001 \
    PAYMENT_UPSTREAM=payment:3002 \
    CONTRACT_UPSTREAM=contract:3003 \
    NOTIFICATION_UPSTREAM=notification:3004

# 1. Apply Alpine security patches released after the base image was built (Trivy fails on CRITICAL).
# 2. Make nginx run without root: no "user" directive, pid file and temp files in /tmp,
#    and let uid 101 write the folders the entrypoint and nginx write to.
RUN apk upgrade --no-cache \
 && sed -i '/^user /d' /etc/nginx/nginx.conf \
 && sed -i 's,^pid .*,pid /tmp/nginx.pid;,' /etc/nginx/nginx.conf \
 && sed -i '/^http {/a \    client_body_temp_path /tmp/client_temp;\n    proxy_temp_path       /tmp/proxy_temp;\n    fastcgi_temp_path     /tmp/fastcgi_temp;\n    uwsgi_temp_path       /tmp/uwsgi_temp;\n    scgi_temp_path        /tmp/scgi_temp;' /etc/nginx/nginx.conf \
 && chown -R 101:0 /var/cache/nginx /etc/nginx/conf.d \
 && chmod -R g+w /var/cache/nginx /etc/nginx/conf.d

COPY proxy-headers.conf /etc/nginx/snippets/proxy-headers.conf
COPY default.conf.template /etc/nginx/templates/default.conf.template

USER 101

EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health > /dev/null || exit 1
