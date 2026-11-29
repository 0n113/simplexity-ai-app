#!/usr/bin/env bash
# CPU time and memory of every process of one app binary over a time window.
#
#   tools/measure-idle.sh [SECONDS] [EXE_PATTERN]
#
# SECONDS      measuring window (default 60)
# EXE_PATTERN  substring of the process executable path
#              (default: this repo's Electron, i.e. a dev instance;
#               use 'Apps/simplexity-' for an installed copy)
#
# Prints per process: CPU seconds used in the window, proportional memory (PSS,
# shared pages split fairly; RSS would count shared libraries many times), and
# the process type. Totals at the end. PSS needs /proc/<pid>/smaps_rollup.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
secs="${1:-60}"
pattern="${2:-$REPO/node_modules/electron/dist/electron}"
hz=$(getconf CLK_TCK)

snap() {
  for p in /proc/[0-9]*; do
    exe="$(readlink "$p/exe" 2>/dev/null)" || continue
    [[ "$exe" == *"$pattern"* ]] || continue
    read -r -a f < "$p/stat" 2>/dev/null || continue
    type="$(grep -a -o -- '--type=[a-z-]*' "$p/cmdline" | head -1)"
    pss="$(awk '/^Pss:/{print int($2/1024)}' "$p/smaps_rollup" 2>/dev/null)"
    echo "${p#/proc/} $((f[13] + f[14])) ${pss:-0} ${type:---type=main}"
  done | sort
}

a="$(snap)"
[[ -n "$a" ]] || { echo "no process matches $pattern" >&2; exit 1; }
sleep "$secs"
b="$(snap)"
join <(echo "$a") <(echo "$b") | awk -v hz="$hz" -v s="$secs" '
  { cpu = ($5 - $2) / hz; tc += cpu; tm += $6
    printf "%-8s %-22s cpu=%6.2fs pss=%5d MB\n", $1, substr($4, 8), cpu, $6 }
  END { printf "TOTAL over %ss: cpu=%.2fs (%.1f%% of one core) pss=%d MB\n", s, tc, 100 * tc / s, tm }'
