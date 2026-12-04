# DevOps-04 – RecettePay

Proof-of-payment platform for drivers and vehicle owners. Four microservices behind an NGINX gateway,
events over RabbitMQ, deployed to Kubernetes with Helm and ArgoCD.

| Folder | What | Owner |
|---|---|---|
| `services/account` | Accounts, JWT, vehicles, driver assignment | Member 1 |
| `services/payment` | Payments ledger, events, backups | Member 2 |
| `services/contract` | Contracts and progress | Member 3 |
| `services/notification` | SMS notifications | Member 4 |
| `frontend/` | React + Vite PWA | Member 4 (shell) + everyone |
| `infra/docker-compose.yml` | Local environment | Member 1 |
| `infra/gateway/` | API gateway (NGINX + JWT) | Member 1 |
| `infra/helm/`, ArgoCD | Kubernetes | Member 3 |
| `.github/workflows/` | CI (`service-ci.yml` is the shared pipeline) | Member 1 |
| `docs/` | Event contracts, JWT contract, setup | everyone |

## Quick start (Git Bash)

```bash
cp infra/.env.example infra/.env     # once; change the values
docker compose -f infra/docker-compose.yml up -d --build
curl http://localhost:8080/health
```

| Component | Port |
|---|---|
| API gateway | 8080 |
| Account / Payment / Contract / Notification | 3001 / 3002 / 3003 / 3004 |
| Frontend (Vite) | 5173 |
| RabbitMQ (management UI) | 5672 (15672) |
| PostgreSQL account / payment / contract / notification | 5433 / 5434 / 5435 / 5436 |
| MinIO (console) | 9000 (9001) |
| Grafana / Prometheus | 3000 / 9090 |

## Docs

- [CONTRIBUTING.md](CONTRIBUTING.md): branches, commits, adding a service to CI
- [docs/jwt.md](docs/jwt.md): JWT format and `JWT_SECRET`
- [docs/github-setup.md](docs/github-setup.md): branch protection, SonarCloud, GHCR, Dependabot
- [infra/gateway/README.md](infra/gateway/README.md): gateway routes and headers
- `docs/events.md`: event contracts (Member 2)
