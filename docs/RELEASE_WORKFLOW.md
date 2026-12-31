# Release & Branching Workflow

This guide documents how changes move from development to production for **PermaRelay** (`https://permarelay.co.in`) in `jujutsu-29/live_it`.

## Branches

| Branch | Purpose | Branched From |
| --- | --- | --- |
| `master` | Production (deployed to live users) | — |
| `staging` | Integration & QA environment | `master` |
| `feat/*`, `fix/*` | Feature work and regular bug fixes | `staging` |
| `hotfix/*` | Urgent production fixes | `master` |

## Standard Release Flow

1. Create a branch from `staging`:
   ```bash
   git checkout staging && git pull
   git checkout -b feat/my-feature
   ```
2. Open a Pull Request targeting **`staging`**.
3. Wait for CI (`Build (production)` and `Build (staging)`) to pass, get review, and merge into `staging`.
4. Verify the change on the Vercel **staging** deployment.
5. When ready to ship, open a Release PR from **`staging` -> `master`**, review the diff, ensure CI is green, and merge to deploy to production.

## Hotfix Flow

Use only for urgent production issues that cannot wait for the next `staging` release:

1. Branch directly from `master`:
   ```bash
   git checkout master && git pull
   git checkout -b hotfix/critical-issue
   ```
2. Open a PR targeting **`master`**, pass CI, review, and merge.
3. **Back-merge `master` into `staging`** so `staging` stays in sync:
   - **Automatic:** [`.github/workflows/sync-staging.yml`](../.github/workflows/sync-staging.yml) automatically back-merges `master` into `staging` on every push to `master` (and can also be triggered manually via `workflow_dispatch`). If a merge conflict occurs, the workflow aborts cleanly and opens a `master` -> `staging` sync PR for manual conflict resolution.
   - **Manual fallback** (if needed):
     ```bash
     git checkout staging && git pull
     git merge origin/master
     git push origin staging
     ```
     *(Or open a PR from `master` -> `staging` if branch protection blocks direct pushes.)*

## Feature Flags & Unshipped Features

Unshipped features stay hidden in production via [`apps/live_it/lib/features.ts`](../apps/live_it/lib/features.ts) and the `NEXT_PUBLIC_APP_ENV` environment variable:

- **Production** (`NEXT_PUBLIC_APP_ENV` unset or `production`): `isStaging` is `false`. Staging-gated flags (e.g. `studio`, `schedule`, `youtubeLinks`) evaluate to `false` so their UI entry points are hidden and routes return 404.
- **Staging** (`NEXT_PUBLIC_APP_ENV=staging`): `isStaging` is `true`, enabling in-progress features for QA on the staging deployment.

### Graduating a Feature to Production

1. Open a PR to `staging` that flips the flag in `apps/live_it/lib/features.ts` from `isStaging` to `true` (or removes the flag check altogether once no longer needed).
2. Verify both production and staging builds pass in CI and test on the staging URL.
3. Merge the release PR (`staging` -> `master`) to ship the feature to production.

## Vercel Setup

1. **Production Branch**: In Vercel Project Settings -> **Git**, set the Production Branch to `master`.
2. **Staging Environment Variable**: In **Settings -> Environment Variables**, add:
   - Key: `NEXT_PUBLIC_APP_ENV`
   - Value: `staging`
   - Scope: **Preview** -> select git branch **`staging`** only.
   - Leave `NEXT_PUBLIC_APP_ENV` unset (or set to `production`) for the **Production** environment.
3. **Canonical Domain & `NEXT_PUBLIC_SITE_URL`**:
   - Set `NEXT_PUBLIC_SITE_URL="https://permarelay.co.in"` for both Production and Staging environments (or assign a custom staging domain such as `staging.permarelay.co.in` to the `staging` git branch if desired).
   - Ensure Google Cloud Console OAuth **Authorized Redirect URIs** include:
     - `https://permarelay.co.in/api/auth/callback/google`
     - `https://permarelay.co.in/api/oauth/youtube/callback`
     - `http://localhost:3000/api/auth/callback/google`
     - `http://localhost:3000/api/oauth/youtube/callback`

## Recommended Branch Protection

Protect both `master` and `staging` to require pull requests, require CI checks (`Build (production)` and `Build (staging)`), and block direct or force pushes.

> **Note:** Run the commands below only after the CI workflow has run at least once on GitHub so the status check names exist.

### Protect `master`

```bash
gh api \
  --method PUT \
  -H "Accept: application/vnd.github+json" \
  /repos/jujutsu-29/live_it/branches/master/protection \
  --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Build (production)",
      "Build (staging)"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "dismiss_stale_reviews": true
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```

### Protect `staging`

```bash
gh api \
  --method PUT \
  -H "Accept: application/vnd.github+json" \
  /repos/jujutsu-29/live_it/branches/staging/protection \
  --input - <<'EOF'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Build (production)",
      "Build (staging)"
    ]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "dismiss_stale_reviews": true
  },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
EOF
```
