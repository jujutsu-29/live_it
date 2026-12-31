#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
TARGET_REF="${1:-${TARGET_REF:-staging}}"
PORT="${PORT:-4000}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${PORT}/health}"
SERVICE_NAME="${SERVICE_NAME:-permarelay-worker}"
LAST_GOOD_SHA_FILE="${APP_DIR}/.last_good_sha"
HEALTH_RETRIES="${HEALTH_RETRIES:-10}"
HEALTH_RETRY_DELAY="${HEALTH_RETRY_DELAY:-3}"

cd "$APP_DIR"

log() {
  printf '[deploy-worker] %s\n' "$*"
}

restart_worker() {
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
    return 1
  fi
}

build_and_restart() {
  log "Installing dependencies with frozen lockfile..."
  pnpm install --frozen-lockfile

  log "Building @liveit/db..."
  pnpm --filter @liveit/db build

  log "Building worker..."
  pnpm --filter worker build

  restart_worker
}

check_health() {
  local attempt
  local http_code
  for attempt in $(seq 1 "$HEALTH_RETRIES"); do
    http_code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$HEALTH_URL" || echo "000")"
    if [ "$http_code" = "200" ]; then
      log "Health check passed (${HEALTH_URL} -> HTTP 200) on attempt ${attempt}/${HEALTH_RETRIES}."
      return 0
    fi
    log "Health check attempt ${attempt}/${HEALTH_RETRIES} returned HTTP ${http_code}; retrying in ${HEALTH_RETRY_DELAY}s..."
    sleep "$HEALTH_RETRY_DELAY"
  done
  return 1
}

checkout_ref() {
  local ref="$1"
  if git rev-parse --verify "origin/${ref}^{commit}" >/dev/null 2>&1; then
    git checkout --force --detach "origin/${ref}"
  else
    git checkout --force --detach "$ref"
  fi
}

PREV_SHA="$(git rev-parse HEAD)"
printf '%s\n' "$PREV_SHA" > "$LAST_GOOD_SHA_FILE"
log "Recorded previous SHA ${PREV_SHA} into ${LAST_GOOD_SHA_FILE}."

log "Fetching latest refs from origin..."
git fetch --prune origin

log "Checking out target ref '${TARGET_REF}'..."
checkout_ref "$TARGET_REF"
NEW_SHA="$(git rev-parse HEAD)"
log "Checked out ${NEW_SHA}."

if build_and_restart && check_health; then
  log "Deployment succeeded at SHA ${NEW_SHA}."
  exit 0
fi

log "ERROR: Deployment of ${NEW_SHA} failed health checks. Rolling back to ${PREV_SHA}..."
git checkout --force --detach "$PREV_SHA"

if build_and_restart && check_health; then
  log "Rollback to ${PREV_SHA} succeeded and worker is healthy."
else
  log "CRITICAL: Rollback to ${PREV_SHA} also failed health checks! Manual intervention required."
fi

exit 1
