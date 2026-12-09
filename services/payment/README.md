# Payment service (Member 2 — Liz Perla)

Records every daily payment (recette) between a driver and a vehicle owner, as **proof that cannot be changed**.

- Language: Python 3.12 / Flask · Port **3002** · Database: PostgreSQL `payment` (port 5434 locally)
- Gateway route: `/api/payments/<path>` → `/<path>` on this service · Auth: JWT from the Account service (`docs/jwt.md`)

## Run locally (Windows, Git Bash)

```bash
cp infra/.env.example infra/.env                     # once, then edit the passwords
docker compose -f infra/docker-compose.yml -f infra/docker-compose.payment.yml up -d rabbitmq postgres-payment
cp services/payment/.env.example services/payment/.env
cd services/payment
py -3.12 -m venv .venv && source .venv/Scripts/activate
pip install -r requirements-dev.txt
flask --app wsgi run --debug --port 3002             # http://localhost:3002/health
```

Tests and lint: `flake8 . && pytest` (coverage must stay ≥ 70%, currently ~99%).

With Docker: uncomment the `payment:` block in `infra/docker-compose.yml`, then
`docker compose -f infra/docker-compose.yml -f infra/docker-compose.payment.yml up -d --build`.
After the first start, protect the ledger in PostgreSQL:
`docker compose -f infra/docker-compose.yml exec -T postgres-payment psql -U payment -d payment < services/payment/migrations/001_append_only.sql`

## How it works

| Rule | How it is done |
|---|---|
| Append-only ledger | `payments` and `payment_status_events` are insert-only: SQLAlchemy guard in `models.py` + PostgreSQL triggers in `migrations/001_append_only.sql` |
| Correction | `POST /{id}/corrections` creates a new row with `correctsId` → original stays visible |
| States | Pending → Confirmed (owner, Mobile Money proof, or 24 h with no answer for cash) / Disputed (owner + reason). Disputed → Confirmed when resolved |
| Status history | Every change is a new event row (who, what, when) = audit log |
| Mobile Money | `PaymentProvider` interface (`request_payment`, `check_status`): `fake` (dev/tests), `mtn-sandbox` (MTN MoMo API direct), `campay` (aggregator: MTN + Orange Money). Chosen with `PAYMENT_PROVIDER`. Access tokens are cached and renewed 10 min before they expire (MTN: 60 min) |
| Balance | expected = daily amount × days since start; owed = expected − confirmed |

## Endpoints

Paths on the service. Through the gateway, add `/api/payments` in front (e.g. `POST /api/payments/`).

| Method | Path | Who |
|---|---|---|
| POST | `/` | driver/owner: record a payment (`CASH` or `MOMO`) |
| GET | `/?contractId=&status=` | list my payments |
| GET | `/{id}` | one payment + its status history |
| POST | `/{id}/confirm` | owner |
| POST | `/{id}/dispute` | owner, body `{"reason": "..."}` |
| POST | `/{id}/corrections` | body `{"amount": -1000, "note": "..."}` |
| GET | `/contracts/{id}/balance` | paid / pending / owed / days late |
| GET | `/drivers/{id}/balance` | all contracts of a driver |
| POST | `/internal/contracts` | Contract service only (blocked by the gateway): daily amount + start date |
| GET | `/health`, `/metrics` | Kubernetes probes, Prometheus |

Full spec: `openapi.yaml`.

## Events

Published: `payment.recorded`, `payment.confirmed`, `payment.disputed`, `payment.late`. Consumed: none.
Contracts and payloads: `docs/events.md`.

## Scheduled jobs (Kubernetes CronJobs, see `values-*.yaml`)

- `flask --app wsgi jobs auto-confirm` — every 15 min, confirms payments pending for more than 24 h
- `flask --app wsgi jobs check-momo` — every 2 min, asks the provider if pending Mobile Money payments succeeded
- `flask --app wsgi jobs detect-late` — every day at 20:00, publishes `payment.late`

## My shared DevOps area

- `docs/events.md` — event contracts
- `infra/docker-compose.payment.yml` — added on top of the team Compose file: MinIO for the backups
  (RabbitMQ needs no extra config: every service declares the exchange `recettepay.events` itself)
- `infra/backup/` — encrypted `pg_dump` of the 4 databases to MinIO, 30-day retention, CronJob, restore procedure (`RESTORE.md`)
