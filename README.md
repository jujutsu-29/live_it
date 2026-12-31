# PermaRelay

**PermaRelay** (`https://permarelay.co.in`) is a 24/7 cloud live streaming studio for YouTube. Upload pre-recorded videos once, connect your YouTube channel or RTMP stream key, and broadcast continuously from the cloud with no local computer required.

## Monorepo Structure

- `apps/live_it` — Next.js web application & Creator Studio (Vercel Root Directory: `apps/live_it`)
- `apps/worker` — FFmpeg cloud streaming worker service
- `packages/db` (`@liveit/db`) — Shared Prisma schema and database client

## Environment Configuration

Copy `.env.example` (or `apps/live_it/.env.example` to `apps/live_it/.env.local`) and configure the required secrets.

Key settings:

- `NEXT_PUBLIC_SITE_URL="https://permarelay.co.in"` — Canonical public origin used for metadata, `sitemap.xml`, `robots.txt`, and OpenGraph tags.
- `LIVEIT_S3_*` — S3 bucket credentials for Singapore video & thumbnail uploads (kept as `LIVEIT_S3_*` for infrastructure compatibility).

### Google OAuth Authorized Redirect URIs

Configure these Authorized Redirect URIs in Google Cloud Console:

- `https://permarelay.co.in/api/auth/callback/google`
- `https://permarelay.co.in/api/oauth/youtube/callback`
- `http://localhost:3000/api/auth/callback/google`
- `http://localhost:3000/api/oauth/youtube/callback`

## Development & Build

```bash
pnpm install

# Build shared database package
pnpm --filter @liveit/db build

# Run the PermaRelay web app locally
pnpm --filter live_it-project dev

# Production build
pnpm --filter live_it-project build
```

See [docs/RELEASE_WORKFLOW.md](./docs/RELEASE_WORKFLOW.md) for branching, staging, and production release procedures.
