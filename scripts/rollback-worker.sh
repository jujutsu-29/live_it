#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
PORT="${PORT:-4000}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${PORT}/health}"
SERVICE_NAME="${SERVICE_NAME:-permarelay-worker}"
LAST_GOOD_SHA_FILE="${APP_DIR}/.last_good_sha"
HEALTH_RETRIES="${HEALTH_RETRIES:-10}"
HEALTH_RETRY_DELAY="${HEALTH_RETRY_DELAY:-3}"

cd "$APP_DIR"

log() {
  printf '[rollback-worker] %s\n' "$*"
}

TARGET_SHA="${1:-}"
if [ -z "$TARGET_SHA" ]; then
  if [ ! -f "$LAST_GOOD_SHA_FILE" ]; then
    log "ERROR: No target SHA provided and ${LAST_GOOD_SHA_FILE} does not exist."
    exit 1
  fi
  TARGET_SHA="$(tr -d '[:space:]' < "$LAST_GOOD_SHA_FILE")"
fi

if [ -z "$TARGET_SHA" ]; then
  log "ERROR: Resolved target rollback SHA is empty."
  exit 1
fi

log "Starting rollback to '${TARGET_SHA}'..."

if ! git rev-parse --verify "${TARGET_SHA}^{commit}" >/dev/null 2>&1; then
  log "Ref '${TARGET_SHA}' not found locally; fetching from origin..."
  git fetch --prune origin
fi

if git rev-parse --verify "origin/${TARGET_SHA}^{commit}" >/dev/null 2>&1; then
  git checkout --force --detach "origin/${TARGET_SHA}"
else
  git checkout --force --detach "$TARGET_SHA"
fi

RESOLVED_SHA="$(git rev-parse HEAD)"
log "Checked out ${RESOLVED_SHA}."

log "Installing dependencies with frozen lockfile..."
pnpm install --frozen-lockfile

log "Building @liveit/db..."
pnpm --filter @liveit/db build

log "Building worker..."
pnpm --filter worker build

if command -v pm2 >/dev/null 2>&1; then
  if pm2 describe "$SERVICE_NAME" >/dev/null 2>&1; then
    log "Restarting PM2 process '${SERVICE_NAME}'..."
    pm2 restart "$SERVICE_NAME" --update-env
  else
    log "Starting PM2 process '${SERVICE_NAME}'..."
    pm2 start apps/worker/dist/index.js --name "$SERVICE_NAME" --cwd "$APP_DIR/apps/worker"
  fi
  pm2 save >/dev/null 2>&1 || true
elif command -v systemctl >/dev/null 2>&1; then
  log "Restarting systemd service '${SERVICE_NAME}'..."
  sudo systemctl restart "$SERVICE_NAME"
else
  log "ERROR: Neither pm2 nor systemctl is available to restart '${SERVICE_NAME}'."
  exit 1
fi

for attempt in $(seq 1 "$HEALTH_RETRIES"); do
  http_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$HEALTH_URL" || echo "000")"
  if [ "$http_code" = "200" ]; then
    log "Rollback health check passed (${HEALTH_URL} -> HTTP 200) on attempt ${attempt}/${HEALTH_RETRIES}."
    log "Worker rolled back and healthy at SHA ${RESOLVED_SHA}."
    exit 0
  fi
  log "Health check attempt ${attempt}/${HEALTH_RETRIES} returned HTTP ${http_code}; retrying in ${HEALTH_RETRY_DELAY}s..."
  sleep "$HEALTH_RETRY_DELAY"
done

log "ERROR: Worker failed health checks after rollback to ${RESOLVED_SHA}."
exit 1
