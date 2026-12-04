# API gateway (NGINX + JWT)

Single entry point on port **8080**. The frontend and any client call only the gateway.

| Path | Service | Auth |
|---|---|---|
| `POST /api/accounts/auth/login` | Account | public, **5 req/min per IP** (burst 5) |
| `POST /api/accounts/auth/register` | Account | public, 10 req/min per IP |
| `/api/accounts/*` | Account `:3001` | JWT |
| `/api/payments/*` | Payment `:3002` | JWT |
| `/api/contracts/*` | Contract `:3003` | JWT |
| `/api/notifications/*` | Notification `:3004` | JWT |
| `/health` | the gateway itself | public |

The prefix is stripped: `GET /api/payments/balance?driverId=…` reaches Payment as `GET /balance?driverId=…`.

## How the JWT check works

1. For a protected route, NGINX sends a subrequest (`auth_request`) to Account's `GET /auth/verify`,
   forwarding the `Authorization: Bearer <token>` header.
2. Account answers `200` with `X-User-Id` and `X-User-Role` headers, or `401`.
3. On `200`, NGINX forwards the request to the service with these headers added:
   - `X-User-Id`: the user id (JWT `sub`)
   - `X-User-Role`: `driver` or `owner`
   - `X-Request-Id`: a unique id per request, useful to follow a request across logs
4. On `401`, the client gets `{"error":"Missing, invalid or expired token"}`.

Your service can trust `X-User-Id` / `X-User-Role` when the request comes through the gateway
(the gateway always overwrites them, so clients cannot spoof them). If you also want to accept direct calls,
verify the JWT yourself with `JWT_SECRET` (see [docs/jwt.md](../../docs/jwt.md)).

Always blocked by the gateway (404): `/api/<service>/internal/*`, `/api/<service>/metrics`,
`/api/<service>/health` and `/api/accounts/auth/verify`. Put service-to-service endpoints under `/internal/`.

## Run locally

```bash
docker compose -f infra/docker-compose.yml up -d --build gateway
curl http://localhost:8080/health
```

Upstreams are resolved at request time, so the gateway starts even if Payment, Contract or Notification
are not running yet; calling them returns `503 {"error":"Service unavailable"}`.

## Configuration

| Variable | Default (Compose) | Kubernetes example |
|---|---|---|
| `ACCOUNT_UPSTREAM` | `account:3001` | `account.staging.svc.cluster.local:3001` |
| `PAYMENT_UPSTREAM` | `payment:3002` | `payment.staging.svc.cluster.local:3002` |
| `CONTRACT_UPSTREAM` | `contract:3003` | `contract.staging.svc.cluster.local:3003` |
| `NOTIFICATION_UPSTREAM` | `notification:3004` | `notification.staging.svc.cluster.local:3004` |

In Kubernetes use the full DNS names: the NGINX resolver does not apply the `search` domains from `resolv.conf`.

## Frontend (Vite) during development

Point the Vite dev server at the gateway so the browser calls the same origin (no CORS needed):

```js
// frontend/vite.config.js
server: { proxy: { '/api': 'http://localhost:8080' } }
```
