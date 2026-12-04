# GitHub, SonarCloud and GHCR setup (Member 1)

These settings live on github.com, not in the code. Do them once, in this order.
Repository: `https://github.com/sanogoyaya/DevOps-04`.

## 1. Account security

- [ ] Turn on two-factor authentication: GitHub → **Settings → Password and authentication → Enable 2FA**.
      Ask the 3 other members to do the same.

## 2. Invite the team

- [ ] Repository → **Settings → Collaborators → Add people**: invite the 3 members with the **Write** role.

## 3. Default branch

- [ ] **Settings → General → Default branch**: set to `develop`, so pull requests target it by default.
- [ ] **Settings → General → Pull Requests**: tick *Allow squash merging*, untick *Allow merge commits*
      (one clean Conventional Commit per PR), and tick *Automatically delete head branches*.

## 4. Protect `main` and `develop`

**Settings → Rules → Rulesets → New ruleset → New branch ruleset**

- Name: `protect-main-develop`, Enforcement: **Active**
- Target branches: **Add target → Include by pattern** → `main`, then again → `develop`
- Rules to tick:
  - [ ] **Restrict deletions**
  - [ ] **Block force pushes**
  - [ ] **Require a pull request before merging**
    - Required approvals: **1**
    - Tick *Dismiss stale pull request approvals when new commits are pushed*
    - Tick *Require conversation resolution before merging*
  - [ ] **Require status checks to pass**
    - Tick *Require branches to be up to date before merging*
    - Add checks: `gate` from the **account** workflow and `gate` from the **gateway** workflow.
      (A check appears in the list only after it has run once, so open a first PR, let it run, then add them.)
    - Each member adds their own `gate` check when they add `<service>-ci.yml`.

Why a `gate` job: each service workflow runs on every PR but skips the heavy CI when its folder did not
change. The `gate` job always reports a result, so a required check never stays "waiting" on PRs that do
not touch that service.

> Rulesets on a private repository need GitHub Pro/Team. If the repo is private on a free plan, either make it
> public or use **Settings → Branches → Add classic branch protection rule** with the same options.

## 5. Actions permissions

- [ ] **Settings → Actions → General → Workflow permissions**: *Read repository contents and packages
      permissions* (the workflows ask for `packages: write` themselves).

## 6. SonarCloud

1. [ ] Go to https://sonarcloud.io → **Log in with GitHub**.
2. [ ] **+ → Create new organization → Import from GitHub**, select the account that owns `DevOps-04`.
       Note the **organization key** (for example `sanogoyaya`).
3. [ ] **+ → Analyze new project → Create a project manually** (a monorepo needs one project per service):
       - Project key: `<organization-key>_recettepay-account`, display name `RecettePay - Account`.
       - Repeat for `gateway` is **not** needed (no code to analyse).
       - Each member creates `<organization-key>_recettepay-<service>` for their service.
4. [ ] In each project: **Administration → Analysis Method** → turn **off** *Automatic Analysis*
       (the GitHub Actions workflow runs the scan; both at once fails).
5. [ ] **My Account → Security → Generate token** (type *User* or *Organization* token). Copy it.
6. [ ] GitHub repo → **Settings → Secrets and variables → Actions**:
       - **Secrets** tab → *New repository secret*: `SONAR_TOKEN` = the token.
       - **Variables** tab → *New repository variable*: `SONAR_ORGANIZATION` = the organization key.

## 7. GHCR (container registry)

Nothing to create. The workflow logs in with the built-in `GITHUB_TOKEN` and pushes
`ghcr.io/sanogoyaya/recettepay-<service>:sha-<short sha>` and `:develop` / `:main`.

After the first push, open the package (your profile → **Packages**) → **Package settings**:
- [ ] *Manage Actions access* → add the `DevOps-04` repository with **Write**.
- [ ] Either make the package **public**, or give the cluster an image pull secret (Member 3).

## 8. Dependabot and security

**Settings → Code security**:
- [ ] **Dependency graph**: Enable.
- [ ] **Dependabot alerts**: Enable.
- [ ] **Dependabot security updates**: Enable.
- [ ] **Secret scanning** and **Push protection**: Enable (blocks a push that contains a key or password).

Version updates are configured in `.github/dependabot.yml` (weekly, PRs into `develop`).
Trivy in the pipeline fails the build on any **CRITICAL** vulnerability in the image.

## 9. Optional: run workflows locally with `act`

```bash
winget install -e --id nektos.act
act pull_request -W .github/workflows/account-ci.yml
```
