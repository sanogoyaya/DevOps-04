# Team rules

## Branches

```
feature/<service>-<task>  --PR-->  develop (deploys to staging)  --PR-->  main (deploys to production)
```

- Branch from `develop`: `git checkout develop && git pull && git checkout -b feature/payment-record-cash`.
- Never push directly to `develop` or `main` (they are protected).
- Every pull request needs **1 review from another member** and **green checks**.

## Commits: Conventional Commits

```
<type>(<scope>): <what, in the imperative>
```

- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `build`.
- Scopes: `account`, `payment`, `contract`, `notification`, `frontend`, `gateway`, `infra`, `ci`.
- Examples: `feat(payment): record cash payment`, `ci(account): add trivy scan`, `fix(gateway): forward request id`.

## Secrets

- Never commit a password, token or key. Use `.env` files (git-ignored) locally and GitHub Secrets / Kubernetes Secrets elsewhere.
- Commit only `.env.example` files with placeholder values.

## Adding your service to CI

1. Copy `.github/workflows/account-ci.yml` to `.github/workflows/<service>-ci.yml`.
2. Replace `account` with your service name everywhere (lines marked `CHANGE`), and set `language: node` or `python`.
3. Node.js: `package.json` needs `lint` and `test` scripts, `test` produces `coverage/lcov.info` and fails under 70%.
   Python: `requirements.txt` (+ optional `requirements-dev.txt`), `flake8` and `pytest` must pass.
4. Add `sonar-project.properties` (copy the Account one) and create the SonarCloud project
   `<org>_recettepay-<service>` (see [docs/github-setup.md](docs/github-setup.md)).
5. Add your folder to `.github/dependabot.yml`.
6. After the first run, ask Member 1 to add `<service>-gate` to the required checks (give your gate job `name: <service>-gate`).

## Before you push

```bash
npm run lint && npm test          # Node.js
flake8 && pytest --cov            # Python
```
