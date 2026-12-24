#!/usr/bin/env bash
set -euo pipefail

export XCROW_INTERNAL_KEY="${XCROW_INTERNAL_KEY:-xcrow-dev-internal-key}"
export XCROW_JWT_SECRET="${XCROW_JWT_SECRET:-xcrow-dev-jwt-secret-change-in-production}"
export XCROW_ADMIN_EMAIL="${XCROW_ADMIN_EMAIL:-admin@xcrow.dev}"
export XCROW_CORE_PORT="${PORT:-${XCROW_CORE_PORT:-8081}}"
export XCROW_BIND="${XCROW_BIND:-0.0.0.0}"
export XCROW_STATIC_DIR="${XCROW_STATIC_DIR:-/app/frontend/dist}"
export XCROW_SHARED_DIR="${XCROW_SHARED_DIR:-/app/shared}"
export XCROW_CORE_URL="http://127.0.0.1:${XCROW_CORE_PORT}"
export XCROW_LEDGER_URL="${XCROW_LEDGER_URL:-http://127.0.0.1:8082}"
export XCROW_ADMIN_URL="${XCROW_ADMIN_URL:-http://127.0.0.1:8083}"
export XCROW_RISK_URL="${XCROW_RISK_URL:-http://127.0.0.1:8084}"
export XCROW_ALLOWED_ORIGIN="${XCROW_ALLOWED_ORIGIN:-${XCROW_PUBLIC_URL:-http://localhost:5173}}"
export XCROW_ASSUME_SSL=false
export XCROW_FORCE_SSL=false
export XCROW_DISABLE_HOST_CHECK=true
export SECRET_KEY_BASE="${SECRET_KEY_BASE:-${XCROW_JWT_SECRET}-rails-production-secret-key-base}"
export RAILS_ENV="${RAILS_ENV:-production}"

PIDS=()
cleanup() {
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup TERM INT EXIT

wait_for() {
  local name="$1" url="$2" key="${3:-}" pid="${4:-}"
  for _ in $(seq 1 600); do
    if [ -n "$key" ]; then
      if curl -fsS -m 1 -H "X-Internal-Key: $key" "$url" >/dev/null 2>&1; then
        echo "[xcrow] $name ready"; return 0
      fi
    else
      if curl -fsS -m 1 "$url" >/dev/null 2>&1; then
        echo "[xcrow] $name ready"; return 0
      fi
    fi
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      echo "[xcrow] $name process ($pid) exited early" >&2
      if [ -f /tmp/xcrow-rails.log ]; then
        echo "[xcrow] --- Rails startup output ---" >&2
        tail -n 120 /tmp/xcrow-rails.log >&2
      fi
      exit 1
    fi
    sleep 0.5
  done
  echo "[xcrow] $name failed to start" >&2
  if [ -n "$pid" ]; then
    echo "[xcrow] $name process ($pid) still alive at timeout" >&2
    ps -o pid,ppid,stat,etime,cmd -p "$pid" >&2 || true
  fi
  if [ -f /tmp/xcrow-rails.log ]; then
    echo "[xcrow] --- Rails startup output ---" >&2
    tail -n 120 /tmp/xcrow-rails.log >&2
  fi
  exit 1
}

echo "[xcrow] starting PHP ledger (8082)"
php -S 127.0.0.1:8082 -t /app/backend/ledger-php/public /app/backend/ledger-php/public/index.php &
PIDS+=("$!")

echo "[xcrow] starting C++ risk engine (8084)"
/usr/local/bin/xcrow-risk &
PIDS+=("$!")

wait_for "PHP ledger" "http://127.0.0.1:8082/internal/health" "$XCROW_INTERNAL_KEY"
wait_for "C++ risk" "http://127.0.0.1:8084/health"

echo "[xcrow] starting Rails admin (8083)"
cd /app/backend/admin-rails
{
  echo "[xcrow] $(ruby -v)"
  echo "[xcrow] $(bundle -v)"
  echo "[xcrow] TURSO_DATABASE_URL=${TURSO_DATABASE_URL:+set}"
  echo "[xcrow] TURSO_AUTH_TOKEN=${TURSO_AUTH_TOKEN:+set}"
  echo "[xcrow] XCROW_CORE_PORT=$XCROW_CORE_PORT XCROW_CORE_URL=$XCROW_CORE_URL"
  bundle check || true
} > /tmp/xcrow-rails.log 2>&1
if [ -z "${TURSO_DATABASE_URL:-}" ] || [ -z "${TURSO_AUTH_TOKEN:-}" ]; then
  ruby bin/rails db:prepare >> /tmp/xcrow-rails.log 2>&1
fi
echo "[xcrow] launching rails server" >> /tmp/xcrow-rails.log
env -u WEB_CONCURRENCY RUBYOPT="${RUBYOPT:+$RUBYOPT }-r/app/scripts/ruby_sync.rb" \
  ruby bin/rails server -p 8083 -b 127.0.0.1 >> /tmp/xcrow-rails.log 2>&1 &
RAILS_PID=$!
PIDS+=("$RAILS_PID")
tail -n +1 -f /tmp/xcrow-rails.log &
PIDS+=("$!")

wait_for "Rails admin" "http://127.0.0.1:8083/up" "" "$RAILS_PID"

echo "[xcrow] starting Go core + React SPA on :$XCROW_CORE_PORT"
exec /usr/local/bin/xcrow-core
