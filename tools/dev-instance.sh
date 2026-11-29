#!/usr/bin/env bash
# Start or stop an isolated development instance of the app.
#
# Isolated means: its own config directory (XDG_CONFIG_HOME), so it has its own
# settings, cookies and single-instance lock and never touches or collides with
# an installed copy that may be running at the same time.
#
#   tools/dev-instance.sh start [--visible] [--config FILE] [--dir DIR]
#   tools/dev-instance.sh stop
#   tools/dev-instance.sh status
#
# start   --visible   show the window (default: start with --hidden, like autostart)
#         --config    JSON file copied to <dir>/SimplexityAI/config.json first
#                     (e.g. to enable shortcuts or Ctrl+Enter for a test)
#         --dir       config directory to use (default: a fresh temp dir)
#
# The instance listens on two local debugging ports:
#   9335  Node inspector of the main process   -> tools/main-eval.mjs
#   9334  Chromium DevTools of every page       -> tools/cdp-eval.mjs
# Output goes to <dir>/app.log. The instance is NOT logged in to Perplexity.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
STATE="${TMPDIR:-/tmp}/simplexity-dev-instance"
ELECTRON="$REPO/node_modules/electron/dist/electron"
INSPECT_PORT="${INSPECT_PORT:-9335}"
CDP_PORT="${CDP_PORT:-9334}"

pids() {
  # Main process of this repo's Electron (renderers carry --type=...).
  for p in /proc/[0-9]*; do
    [[ "$(readlink "$p/exe" 2>/dev/null)" == "$ELECTRON" ]] || continue
    grep -qa -- '--type=' "$p/cmdline" 2>/dev/null && continue
    echo "${p#/proc/}"
  done
}

case "${1:-}" in
  start)
    shift
    visible=0; config=""; dir=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --visible) visible=1 ;;
        --config) config="$2"; shift ;;
        --dir) dir="$2"; shift ;;
        *) echo "unknown option $1" >&2; exit 2 ;;
      esac
      shift
    done
    [[ -x "$ELECTRON" ]] || { echo "run npm ci first ($ELECTRON missing)" >&2; exit 1; }
    [[ -z "$(pids)" ]] || { echo "a dev instance is already running: $(pids)" >&2; exit 1; }
    dir="${dir:-$(mktemp -d "${TMPDIR:-/tmp}/simplexity-dev.XXXXXX")}"
    mkdir -p "$dir/SimplexityAI"
    if [[ -n "$config" ]]; then cp "$config" "$dir/SimplexityAI/config.json"
    elif [[ ! -f "$dir/SimplexityAI/config.json" ]]; then
      # Keep test runs quiet: no autostart entry, no announcement popups.
      echo '{"autoStartEnabled":false,"dismissedNotifications":["5","6","7","8","9"]}' > "$dir/SimplexityAI/config.json"
    fi
    args=(. "--inspect=$INSPECT_PORT" "--remote-debugging-port=$CDP_PORT")
    [[ $visible == 1 ]] || args+=(--hidden)
    cd "$REPO"
    XDG_CONFIG_HOME="$dir" setsid "$ELECTRON" "${args[@]}" > "$dir/app.log" 2>&1 < /dev/null &
    echo "$dir" > "$STATE"
    for _ in $(seq 1 100); do
      curl -s "127.0.0.1:$INSPECT_PORT/json/list" 2>/dev/null | grep -q webSocket && break
      sleep 0.1
    done
    echo "started pid $(pids) config=$dir log=$dir/app.log"
    ;;
  stop)
    for p in $(pids); do kill "$p"; done
    for _ in $(seq 1 100); do [[ -z "$(pids)" ]] && break; sleep 0.1; done
    [[ -z "$(pids)" ]] && echo stopped || { echo "still running: $(pids)" >&2; exit 1; }
    ;;
  status)
    p="$(pids)"
    if [[ -n "$p" ]]; then echo "running pid $p config=$(cat "$STATE" 2>/dev/null)"; else echo "not running"; fi
    ;;
  *)
    sed -n '2,22p' "$0"; exit 2 ;;
esac
