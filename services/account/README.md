# Account service

Owner: Member 1. Node.js 22 + Express 5, PostgreSQL, RabbitMQ.

Sign-up and login (bcrypt password hash, JWT), driver and owner profiles, vehicles, and assigning a
driver to a vehicle. Port **3001**. Through the gateway every path is prefixed with `/api/accounts`.

## Run

With Docker (everything in containers):

```bash
cp infra/.env.example infra/.env          # once; fill in the values
docker compose -f infra/docker-compose.yml up -d --build account gateway
curl http://localhost:3001/health
```

With hot reload (service on your machine, dependencies in Docker):

```bash
docker compose -f infra/docker-compose.yml up -d postgres-account rabbitmq
cd services/account
cp .env.example .env                       # once; use the same password as POSTGRES_ACCOUNT_PASSWORD
npm install
npm run dev
```

Tests and lint (no database needed, tests use an in-memory PostgreSQL):

```bash
npm run lint
npm test          # coverage report in coverage/, fails under 70%
```

## Configuration

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3001` | |
| `DATABASE_URL` | required | `postgres://account:<password>@localhost:5433/account` |
| `RABBITMQ_URL` | `amqp://guest:guest@localhost:5672` | |
| `JWT_SECRET` | required | at least 32 characters, same in every service |
| `JWT_EXPIRES_IN` | `1h` | |
| `BCRYPT_ROUNDS` | `10` | |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `silent` |

The schema is created at start-up (`CREATE TABLE IF NOT EXISTS`, see `src/db.js`).

## Endpoints

Full spec: [openapi.yaml](openapi.yaml).

| Method | Path | Who | What |
|---|---|---|---|
| POST | `/auth/register` | public | Create a driver or owner account; returns a token |
| POST | `/auth/login` | public | Phone + password → JWT (rate-limited at the gateway) |
| GET | `/auth/verify` | gateway only | Checks the JWT, returns `X-User-Id` / `X-User-Role` |
| GET | `/accounts/me` | any user | Own profile |
| PATCH | `/accounts/me` | any user | Update `fullName`, `email`, `licenseNumber`, `nationalId`, `city` |
| GET | `/accounts/drivers?phone=` | owner | Find a driver by phone |
| POST | `/vehicles` | owner | Register a vehicle |
| GET | `/vehicles` | any user | Owner: vehicles owned. Driver: vehicle assigned |
| GET | `/vehicles/:id` | owner or its driver | One vehicle |
| POST | `/vehicles/:id/assign` | owner of the vehicle | Assign a driver; publishes `driver.assigned` |
| GET | `/internal/users/:id` | other services | Name, phone, email, role (blocked by the gateway) |
| GET | `/health` | probes | `200` if the database answers, else `503` |
| GET | `/metrics` | Prometheus | Default Node metrics + HTTP + business counters |

Rules: a driver drives one vehicle at a time (`409` otherwise); assigning a new driver ends the vehicle's
previous assignment (kept in `driver_assignments`).

## Events

Exchange `recettepay.events` (topic, durable). See [docs/events.md](../../docs/events.md).

| Direction | Event | Payload | Queue |
|---|---|---|---|
| Published | `driver.assigned` | `driverId, ownerId, vehicleId` | — |
| Consumed | `contract.completed` | `contractId, driverId, vehicleId` | `account.contract.completed` |

On `contract.completed` the driver becomes the vehicle's owner (end of a work-and-pay contract), recorded in
`ownership_transfers`. Handling is idempotent on `contractId`. If the payload carries `"type": "rental"`,
ownership does not change; Contract (Member 3) should add this field so rentals are told apart.

A message whose handler fails is retried once, then dropped and logged.

## Metrics

`http_requests_total`, `http_request_duration_seconds` (labels `method`, `route`, `status`),
`account_registrations_total{role}`, `account_logins_total{result}`, `account_driver_assignments_total`,
`account_events_published_total{event,result}`, `account_events_consumed_total{event,result}`.

## Deployment

- Image: `ghcr.io/sanogoyaya/recettepay-account` (multi-stage, runs as the non-root `node` user).
- Helm values for the shared chart: [values-staging.yaml](values-staging.yaml), [values-prod.yaml](values-prod.yaml).
  Kubernetes Secrets expected: `account-db` (`url`), `jwt` (`secret`), `rabbitmq` (`url`).
