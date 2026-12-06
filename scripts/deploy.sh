#!/usr/bin/env bash
# Server-side deploy for PDFMonkey. Runs on the VPS as `deploy` (invoked by GitHub Actions over SSH,
# or manually: bash scripts/deploy.sh [git-ref]). Same pattern as id-photo-maker.com's deploy.sh.
#
# Two pm2 processes: nativepdf-web (Next standalone, :3013) and nativepdf-engine (uvicorn, :8013).
# Safety: single-run lock, build verification, health check (web + engine), automatic rollback
# to the previous commit + previous .next build on any failure. Never touches .env.production or .data.
set -Eeuo pipefail

APP_NAME="nativepdf"
APP_DIR="${APP_DIR:-$HOME/apps/nativepdf}"
WEB_PORT="${WEB_PORT:-3013}"
BRANCH="${BRANCH:-main}"
TARGET_REF="${1:-origin/$BRANCH}"
HEALTH_URL="http://127.0.0.1:${WEB_PORT}/api/v1/health" # reports engine status too
HEALTH_RETRIES=30
LOCK_FILE="/tmp/${APP_NAME}-deploy.lock"
WEB="$APP_DIR/apps/web"
ENGINE="$APP_DIR/services/pdf-engine"

log()  { printf '\n[%s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { printf '\n❌ %s\n' "$*" >&2; }

# Non-login SSH shells often lack node/pm2/uv on PATH (nvm, ~/.local/bin)
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
export PATH="$HOME/.local/bin:$PATH" COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
for bin in git node corepack pm2 uv curl flock; do
  command -v "$bin" >/dev/null 2>&1 || { fail "Missing required command: $bin"; exit 1; }
done

# Only one deploy at a time
exec 9>"$LOCK_FILE"
flock -n 9 || { fail "Another deploy is already running"; exit 1; }

cd "$APP_DIR"
[ -d .git ] || { fail "$APP_DIR is not a git checkout"; exit 1; }
[ -f .env.production ] || { fail "Missing $APP_DIR/.env.production"; exit 1; }

PREV_SHA="$(git rev-parse HEAD)"
ROLLBACK_READY=0
DEPLOY_OK=0

health_check() {
  local i
  for i in $(seq 1 "$HEALTH_RETRIES"); do
    if curl --fail --silent --max-time 5 "$HEALTH_URL" 2>/dev/null | grep -q '"status":"ok"'; then
      return 0
    fi
    sleep 2
  done
  curl --silent --max-time 5 "$HEALTH_URL" || true
  return 1
}

install_deps() {
  (cd "$WEB" && corepack pnpm install --frozen-lockfile)
  (cd "$ENGINE" && uv sync --frozen --no-dev --no-install-project)
}

rollback() {
  fail "Deploy failed — rolling back to ${PREV_SHA:0:7}"
  git reset --hard "$PREV_SHA" || true
  if [ "$ROLLBACK_READY" = 1 ] && [ -d "$WEB/.next.bak" ]; then
    rm -rf "$WEB/.next" && mv "$WEB/.next.bak" "$WEB/.next"
  fi
  install_deps || true
  pm2 startOrReload ecosystem.config.cjs --update-env || true
  if health_check; then
    fail "Rolled back; previous version is serving again."
  else
    fail "Rollback health check FAILED — manual intervention needed."
    pm2 logs "$APP_NAME-web" --lines 40 --nostream || true
    pm2 logs "$APP_NAME-engine" --lines 40 --nostream || true
  fi
}

on_exit() {
  local code=$?
  if [ "$DEPLOY_OK" != 1 ] && [ "$code" -ne 0 ]; then
    rollback
  fi
  exit "$code"
}
trap on_exit EXIT

log "📥 Fetching $TARGET_REF (current: ${PREV_SHA:0:7})"
git fetch --prune origin
git reset --hard "$TARGET_REF"
NEW_SHA="$(git rev-parse HEAD)"

if [ "$NEW_SHA" = "$PREV_SHA" ] && [ -f "$WEB/.next/standalone/server.js" ] && pm2 describe "$APP_NAME-web" >/dev/null 2>&1 && [ "${FORCE:-0}" != 1 ]; then
  log "Already at ${NEW_SHA:0:7} and running — nothing to do (FORCE=1 to redeploy)"
  DEPLOY_OK=1
  exit 0
fi

log "💾 Backing up current build"
rm -rf "$WEB/.next.bak"
[ -d "$WEB/.next" ] && cp -a "$WEB/.next" "$WEB/.next.bak"
ROLLBACK_READY=1

log "📦 Installing dependencies (web: pnpm, engine: uv)"
install_deps

log "🏗️  Building Next.js"
# NEXT_PUBLIC_* are baked in at build time, so the build needs the production env.
(cd "$WEB" && set -a && . "$APP_DIR/.env.production" && set +a && corepack pnpm build)
test -f "$WEB/.next/standalone/server.js" || { fail "Build produced no standalone server.js"; exit 1; }
# Standalone output doesn't include static assets; copy them next to server.js.
# Copy contents (src/.): tracing may already have created standalone/public (e.g. logo.png read by OG images),
# and `cp -a dir existing-dir` would nest it as public/public.
mkdir -p "$WEB/.next/standalone/.next/static" "$WEB/.next/standalone/public"
cp -a "$WEB/.next/static/." "$WEB/.next/standalone/.next/static/"
cp -a "$WEB/public/." "$WEB/.next/standalone/public/"

log "🔄 Reloading PM2 ($APP_NAME-web :$WEB_PORT, $APP_NAME-engine)"
mkdir -p "$APP_DIR/.data"
pm2 startOrReload ecosystem.config.cjs --update-env

log "🌐 Health check $HEALTH_URL"
health_check || {
  pm2 logs "$APP_NAME-web" --lines 40 --nostream || true
  pm2 logs "$APP_NAME-engine" --lines 40 --nostream || true
  exit 1
}

pm2 save
rm -rf "$WEB/.next.bak"
DEPLOY_OK=1
log "✅ Deployed ${NEW_SHA:0:7} (previous ${PREV_SHA:0:7})"
