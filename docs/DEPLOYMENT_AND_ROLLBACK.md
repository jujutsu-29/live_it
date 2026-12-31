# Deployment & Rollback Runbook

Actionable release and rollback procedures for **PermaRelay** across **Vercel** (Next.js web app), **AWS Lightsail** (streaming worker), **AWS S3** (media storage), and **PostgreSQL / Prisma**.

See also [RELEASE_WORKFLOW.md](./RELEASE_WORKFLOW.md) for branching and feature-flag conventions.

---

## 1. Vercel Staging & Production Rollback

Vercel automatically builds and deploys `staging` (Preview) and `master` (Production).

### Instant Rollback (Vercel Dashboard)
1. Open the project in the **Vercel Dashboard -> Deployments**.
2. Filter by environment (**Production** or **Preview / `staging`**).
3. Locate the last known healthy deployment, open the `...` menu, and select **Instant Rollback** (Production) or **Redeploy** (Staging).
4. Verify `https://permarelay.co.in` (or the staging preview URL) responds cleanly and authentication/API routes work.

### CLI Rollback
```bash
# List recent deployments
vercel ls

# Immediately roll back production to a previous deployment URL
vercel rollback <previous-deployment-url>
```

### Keep Git Aligned
An Instant Rollback only switches Vercel's active alias; the next push to `master` or `staging` will redeploy `HEAD`. Follow up with a revert PR so Git stays in sync:
```bash
git checkout master && git pull
git checkout -b hotfix/revert-bad-release
git revert <bad-commit-sha>
git push -u origin hotfix/revert-bad-release
```

---

## 2. Lightsail Worker Automated Deploy & 1-Command Rollback

The streaming worker (`apps/worker`, process name `permarelay-worker`) is deployed via [`.github/workflows/deploy-worker.yml`](../.github/workflows/deploy-worker.yml) using [`scripts/deploy-worker.sh`](../scripts/deploy-worker.sh) and [`scripts/rollback-worker.sh`](../scripts/rollback-worker.sh).

### Required GitHub Secrets

Configure these secrets under **Repository Settings -> Secrets and variables -> Actions** (or per GitHub Environment: `staging` and `production`):

| Secret / Variable | Type | Description |
| --- | --- | --- |
| `LIGHTSAIL_HOST` | Secret | Public IP or hostname of the Lightsail instance |
| `LIGHTSAIL_USER` | Secret | SSH username (e.g., `ubuntu`) |
| `LIGHTSAIL_SSH_KEY` | Secret | Private SSH key authorized for `LIGHTSAIL_USER` |
| `WORKER_HEALTH_URL` | Secret | Public/proxied `GET /health` URL expected to return HTTP `200` |
| `LIGHTSAIL_APP_DIR` | Variable *(optional)* | Repo path on Lightsail (defaults to `/opt/permarelay`) |

> **Graceful Skip:** If any required secret is not yet configured, `deploy-worker.yml` logs a clear notice and skips deployment so pushes to `staging` never fail CI.

### Automated Deployment Flow
- **Automatic on Staging:** Pushing to `staging` with changes under `apps/worker/**` or `packages/db/**` triggers `deploy-worker.yml`.
- **Manual Deploy (`staging` or `production`):** Run **Actions -> Deploy Worker -> Run workflow** (or `gh workflow run deploy-worker.yml -f environment=production`).
- **Auto-Rollback on Failure:**
  1. `scripts/deploy-worker.sh` records the current `HEAD` into `.last_good_sha` before pulling.
  2. Builds `@liveit/db` and `worker` with `pnpm install --frozen-lockfile`, restarts `permarelay-worker` (PM2 or `systemd`), and polls `http://127.0.0.1:${PORT:-4000}/health` (10 retries).
  3. If either the local health check or the external `WORKER_HEALTH_URL` check fails to return HTTP `200`, the worker automatically rolls back to `.last_good_sha` and restarts.

### 1-Command Rollback

**Option A — GitHub Actions (recommended):**
```bash
# Roll back to a specific git SHA
gh workflow run deploy-worker.yml -f environment=production -f rollback_ref=<known-good-sha>
```

**Option B — Direct SSH on Lightsail:**
```bash
# Roll back immediately to .last_good_sha
ssh <user>@<lightsail-host> "cd /opt/permarelay && bash scripts/rollback-worker.sh"

# Or roll back to an explicit git SHA
ssh <user>@<lightsail-host> "cd /opt/permarelay && bash scripts/rollback-worker.sh <known-good-sha>"
```

---

## 3. S3 Bucket CORS, Lifecycle & Backup Checklist

Verify these settings for both staging and production media buckets (`AWS_S3_BUCKET`):

### CORS Policy
- [ ] **AllowedOrigins:** `https://permarelay.co.in`, staging domain (if used), and `http://localhost:3000` (staging/dev bucket only).
- [ ] **AllowedMethods:** `GET`, `PUT`, `HEAD`.
- [ ] **AllowedHeaders:** `*` (or `Authorization`, `Content-Type`, `x-amz-*`).
- [ ] **ExposeHeaders:** `ETag`.
- [ ] **MaxAgeSeconds:** `3600`.

### Lifecycle Rules
- [ ] **Abort incomplete multipart uploads:** Delete incomplete multipart uploads after **7 days** to avoid silent storage cost leaks.
- [ ] **Noncurrent versions cleanup:** Expire noncurrent object versions after **30 days** (when versioning is enabled).
- [ ] **Temporary / staging media expiration:** Expire staging bucket uploads after **14–30 days** to keep staging storage bounded.

### Backup & Security
- [ ] **Block Public Access:** All four "Block Public Access" toggles enabled; all reads/writes use presigned URLs.
- [ ] **Bucket Versioning:** Enabled on production bucket so accidental deletes or overwrites can be recovered.
- [ ] **Least-Privilege IAM:** App/worker IAM policy scoped to the specific bucket and `uploads/*` prefix (`s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload`).
- [ ] **Default Encryption:** SSE-S3 (AES-256) or SSE-KMS enabled by default.

---

## 4. Prisma Migration Safety (`prisma migrate deploy`)

Database schema changes live in `packages/db/prisma/migrations`.

### Safe Deployment Rules
1. **Always run `prisma migrate deploy`** in staging and production — **never** run `prisma migrate dev` or `prisma db push` against shared databases:
   ```bash
   pnpm --filter @liveit/db exec prisma migrate deploy
   ```
2. **Take a DB snapshot before destructive migrations:** Before any `DROP COLUMN`, `DROP TABLE`, or data-transforming migration, create a point-in-time snapshot/backup of PostgreSQL.
3. **Use Expand-and-Contract for rollback-safe releases:**
   - **Release 1 (Expand):** Add new nullable columns/tables; deploy app + worker code that writes to both old and new fields. Rolling back code remains 100% compatible with the schema.
   - **Release 2 (Migrate & Switch):** Backfill data and switch reads to the new columns.
   - **Release 3 (Contract):** Remove old columns only after the previous release is stable and no rollback is needed.

### Recovering a Failed Migration
```bash
# 1. Inspect migration state
pnpm --filter @liveit/db exec prisma migrate status

# 2. If a migration failed mid-way and you reverted its SQL changes manually:
pnpm --filter @liveit/db exec prisma migrate resolve --rolled-back "<migration_name>"

# 3. Re-run pending migrations once fixed
pnpm --filter @liveit/db exec prisma migrate deploy
```
