#!/usr/bin/env bash
set -euo pipefail

# Restart/update script to run on a Lightsail VM after `git pull`.
# - Re-installs deps (lockfile-aware)
# - Builds clients
# - Rsyncs static assets to /srv
# - Restarts services

# If you run it manually over SSH as a normal user, it will re-exec via sudo.
if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "[lightsail] Not running as root; re-running via sudo"
  exec sudo -E bash "$0" "$@"
fi

APP_USER="${APP_USER:-ubuntu}"
APP_DIR="${APP_DIR:-/home/${APP_USER}/games}"
GAMES_PORT="${GAMES_PORT:-8080}"

# Node/V8 heap size for Vite builds (MB).
BUILD_MAX_OLD_SPACE_MB="${BUILD_MAX_OLD_SPACE_MB:-1024}"

log() { echo "[lightsail] $*"; }

die() {
  echo "[lightsail] ERROR: $*" >&2
  exit 1
}

require_cmd() {
  local cmd="$1"
  command -v "$cmd" >/dev/null 2>&1 || die "Missing required command: $cmd"
}

maybe_validate_caddyfile() {
  # Caddy may not be installed in some dev contexts; skip validation if absent.
  if command -v caddy >/dev/null 2>&1; then
    log "Validating Caddyfile"
    caddy validate --config /etc/caddy/Caddyfile
  else
    log "NOTE: 'caddy' command not found; skipping Caddyfile validation"
  fi
}

npm_install() {
  # Usage: npm_install <dir> <mode>
  # mode: server|client
  local dir="$1"
  local mode="$2"
  local omit_flag=""
  if [[ "$mode" == "server" ]]; then
    omit_flag="--omit=dev"
  fi

  if [[ -f "$dir/package-lock.json" || -f "$dir/npm-shrinkwrap.json" ]]; then
    log "Installing npm deps via npm ci ($mode): $dir"
    if ! su - "$APP_USER" -c "cd '$dir' && npm ci $omit_flag --no-audit --no-fund --progress=false"; then
      log "npm ci failed (lockfile drift is common after dependency updates); falling back to npm install ($mode): $dir"
      su - "$APP_USER" -c "cd '$dir' && npm install $omit_flag --no-audit --no-fund --progress=false"
    fi
  else
    log "No lockfile found; using npm install ($mode): $dir"
    su - "$APP_USER" -c "cd '$dir' && npm install $omit_flag --no-audit --no-fund --progress=false"
  fi
}

main() {
  require_cmd su
  require_cmd rsync
  require_cmd systemctl
  require_cmd npm
  require_cmd apt-get

  [[ -d "$APP_DIR/.git" ]] || die "Repo not found at $APP_DIR (expected a git checkout)"

  log "Using APP_DIR=$APP_DIR (user: $APP_USER)"

  if [[ ! -x /usr/games/stockfish ]]; then
    log "Installing Stockfish chess engine"
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y stockfish
  fi

  log "Installing backend deps"
  npm_install "$APP_DIR/apps/ws" server

  log "Building clients (Vite base paths under /games/*)"
  npm_install "$APP_DIR/snake/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/snake/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/snake/ npm run build"

  npm_install "$APP_DIR/maze/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/maze/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/maze/ npm run build"

  npm_install "$APP_DIR/comet/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/comet/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/comet/ npm run build"
  npm_install "$APP_DIR/wallmover/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/wallmover/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/wallmover/ npm run build"

  npm_install "$APP_DIR/archimedes/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/archimedes/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/archimedes/ npm run build"

  npm_install "$APP_DIR/fling/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/fling/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/fling/ npm run build"

  npm_install "$APP_DIR/typing/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/typing/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/typing/ npm run build"

  npm_install "$APP_DIR/piano/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/piano/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/piano/ npm run build"

  npm_install "$APP_DIR/gameroom/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/gameroom/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/gameroom/ npm run build"

  npm_install "$APP_DIR/alphabet/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/alphabet/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/alphabet/ npm run build"

  npm_install "$APP_DIR/packages/touch-controls" client
  npm_install "$APP_DIR/pacfriends/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/pacfriends/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/pacfriends/ npm run build"

  npm_install "$APP_DIR/submarine/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/submarine/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/submarine/ npm run build"
  npm_install "$APP_DIR/race/client" client
  su - "$APP_USER" -c "cd '$APP_DIR/race/client' && NODE_OPTIONS=--max-old-space-size=$BUILD_MAX_OLD_SPACE_MB VITE_BASE=/games/race/ npm run build"

  log "Deploying static files to /srv"
  mkdir -p /srv/games /srv/games/snake /srv/games/maze /srv/games/comet /srv/games/wallmover /srv/games/archimedes /srv/games/fling /srv/games/typing /srv/games/piano /srv/games/gameroom /srv/games/alphabet /srv/games/pacfriends /srv/games/submarine /srv/games/race
  rsync -a --delete "$APP_DIR/infra/site/games/" /srv/games/
  rsync -a --delete "$APP_DIR/snake/client/dist/" /srv/games/snake/
  rsync -a --delete "$APP_DIR/maze/client/dist/" /srv/games/maze/
  rsync -a --delete "$APP_DIR/comet/client/dist/" /srv/games/comet/
  rsync -a --delete "$APP_DIR/wallmover/client/dist/" /srv/games/wallmover/
  rsync -a --delete "$APP_DIR/archimedes/client/dist/" /srv/games/archimedes/
  rsync -a --delete "$APP_DIR/fling/client/dist/" /srv/games/fling/
  rsync -a --delete "$APP_DIR/typing/client/dist/" /srv/games/typing/
  rsync -a --delete "$APP_DIR/piano/client/dist/" /srv/games/piano/
  rsync -a --delete "$APP_DIR/gameroom/client/dist/" /srv/games/gameroom/
  rsync -a --delete "$APP_DIR/alphabet/client/dist/" /srv/games/alphabet/
  rsync -a --delete "$APP_DIR/pacfriends/client/dist/" /srv/games/pacfriends/
  rsync -a --delete "$APP_DIR/submarine/client/dist/" /srv/games/submarine/
  rsync -a --delete "$APP_DIR/race/client/dist/" /srv/games/race/
  chmod -R a+rX /srv

  log "Installing Caddyfile"
  mkdir -p /etc/caddy
  cp "$APP_DIR/infra/caddy/Caddyfile" /etc/caddy/Caddyfile
  maybe_validate_caddyfile

  log "Restarting services"
  systemctl daemon-reload || true
  systemctl restart games-backend caddy

  log "Done. Check logs with: journalctl -u games-backend -n 200 --no-pager && journalctl -u caddy -n 200 --no-pager"
}

main "$@"
