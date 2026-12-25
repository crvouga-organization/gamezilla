#!/usr/bin/env bash
WORKSPACE_INSTALL_STAMP="node_modules/.workspace-install-fingerprint"

WORKSPACE_RUNTIME_MARKER="node_modules/.workspace-runtime-only"

workspace_needs_full_generation() {
  [ "${WORKSPACE_RUNTIME_INSTALL:-0}" != 1 ] && [ -f "$WORKSPACE_RUNTIME_MARKER" ]
}

workspace_package_dirs() {
  bun "$(dirname "${BASH_SOURCE[0]}")/../scripts/workspace-globs.ts"
}

workspace_install_fingerprint() {
  local manifests packages
  packages="$(workspace_package_dirs)" || return 1
  manifests="$(
    shopt -s nullglob
    set -- package.json patches/*.patch
    while IFS= read -r dir; do
      [ -z "$dir" ] || set -- "$@" "$dir/package.json"
    done <<< "$packages"
    [ "$#" -gt 0 ] && printf '%s\n' "$@" | LC_ALL=C sort || true
  )"
  {
    printf '%s\n' "$manifests"
    cat bun.lock mise.toml bunfig.toml 2>/dev/null || true
    if [ -n "$manifests" ]; then
      printf '%s\n' "$manifests" | tr '\n' '\0' | xargs -0 cat 2>/dev/null || true
    fi
  } | cksum
}

workspace_install_is_current() {
  [ -x node_modules/.bin/turbo ] &&
    [ -f "$WORKSPACE_INSTALL_STAMP" ] &&
    [ "$(cat "$WORKSPACE_INSTALL_STAMP")" = "$(workspace_install_fingerprint)" ]
}

workspace_bun_install() {
  local flags=(--frozen-lockfile)
  [ "${WORKSPACE_RUNTIME_INSTALL:-0}" != 1 ] || flags+=(--ignore-scripts)
  TURBO_UI=false bun install "${flags[@]}" 2>&1 | tee "$1" >>"${WORKSPACE_LAUNCH_LOG:-/dev/null}"
}

workspace_install_locked() {
  if workspace_install_is_current; then
    workspace_needs_full_generation || return 0
    TURBO_UI=false bun run ffmpeg:install || return 1
    TURBO_UI=false bun run generate || return 1
    rm -f "$WORKSPACE_RUNTIME_MARKER"
    return 0
  fi
  local log backup dir
  rm -f "$WORKSPACE_INSTALL_STAMP"
  mkdir -p .cache || return 1
  log="$(mktemp .cache/workspace-install.XXXXXX)" || return 1
  echo "==> bun install --frozen-lockfile"
  if ! workspace_bun_install "$log"; then
    if ! grep -Eq '^EEXIST: (File exists: failed to (symlink dependencies|link package)|failed to link binaries)' "$log"; then
      if [ -z "${WORKSPACE_LAUNCH_LOG:-}" ]; then cat "$log" >&2; fi
      rm -f "$log"
      return 1
    fi
    echo "==> rebuilding conflicting Bun dependency links"
    local links=()
    local packages candidates=(node_modules/.bun node_modules/.bin)
    packages="$(workspace_package_dirs)" || return 1
    while IFS= read -r dir; do
      [ -z "$dir" ] || candidates+=("$dir/node_modules/.bin")
    done <<< "$packages"
    for dir in "${candidates[@]}"; do
      [ -e "$dir" ] || [ -L "$dir" ] || continue
      if [ -L "$(dirname "$dir")" ]; then
        echo "!!! cannot repair linked dependency directory $(dirname "$dir")" >&2
        return 1
      fi
      links+=("$dir")
    done
    backup="$(mktemp -d .cache/workspace-links.XXXXXX)" || return 1
    for dir in "${links[@]}"; do
      mkdir -p "$backup/$(dirname "$dir")" || return 1
      mv "$dir" "$backup/$dir" || return 1
    done
    if ! workspace_bun_install "$log"; then
      if [ -z "${WORKSPACE_LAUNCH_LOG:-}" ]; then cat "$log" >&2; fi
      echo "!!! previous dependency links saved in $backup" >&2
      return 1
    fi
    rm -rf "$backup"
  fi
  rm -f "$log"
  mkdir -p "$(dirname "$WORKSPACE_INSTALL_STAMP")"
  if [ "${WORKSPACE_RUNTIME_INSTALL:-0}" = 1 ]; then
    TURBO_UI=false bun run generate:runtime || return 1
    touch "$WORKSPACE_RUNTIME_MARKER"
  else
    rm -f "$WORKSPACE_RUNTIME_MARKER"
  fi
  workspace_install_fingerprint >"$WORKSPACE_INSTALL_STAMP"
}

workspace_install() {
  mkdir -p .cache
  if command -v flock >/dev/null 2>&1; then
    flock .cache/workspace-install.lock bash "${BASH_SOURCE[0]}"
  elif command -v lockf >/dev/null 2>&1; then
    lockf -k .cache/workspace-install.lock bash "${BASH_SOURCE[0]}"
  else
    workspace_install_locked
  fi
}

workspace_now_ms() {
  if [ -n "${EPOCHREALTIME:-}" ]; then
    local now="$EPOCHREALTIME"
    local frac="${now#*.}000"
    printf '%s%s\n' "${now%.*}" "${frac:0:3}"
    return 0
  fi
  local ms
  ms="$(date +%s%3N 2>/dev/null || true)"
  case "$ms" in
    ''|*[!0-9]*)
      if command -v perl >/dev/null 2>&1; then
        perl -MTime::HiRes=time -e 'printf "%.0f\n", time * 1000' 2>/dev/null ||
          printf '%s\n' "$(( $(date +%s) * 1000 ))"
      else
        printf '%s\n' "$(( $(date +%s) * 1000 ))"
      fi
      ;;
    *)
      printf '%s\n' "$ms"
      ;;
  esac
}

workspace_prepare_launch() {
  export WORKSPACE_INSTALL_MS=0
  if ! workspace_install_is_current || ! workspace_activate_tools quiet; then
    local install_start_ms install_end_ms
    install_start_ms="$(workspace_now_ms)"
    echo "==> preparing missing or changed workspace dependencies"
    "$WORKSPACE_PATH/platform/build/workspace-cli-harness/workspace/setup.sh" runtime || return 1
    workspace_activate_tools || return 1
    install_end_ms="$(workspace_now_ms)"
    export WORKSPACE_INSTALL_MS="$((install_end_ms - install_start_ms))"
  fi
}

workspace_warn_unmerged() {
  local count marked
  count="$(git diff --name-only --diff-filter=U -z 2>/dev/null | tr -cd '\0' | wc -c | tr -d ' ' || true)"
  if [ "${count:-0}" -eq 0 ]; then
    return 0
  fi
  echo "!!! merge in progress: $count unmerged path(s); dev may fail until the merge is concluded" >&2
  marked="$(git diff --name-only --diff-filter=U -z 2>/dev/null |
    xargs -0 grep -lE '^(<<<<<<<|>>>>>>>)( |$)' 2>/dev/null || true)"
  if [ -n "$marked" ]; then
    echo "!!! conflict markers remain in:" >&2
    printf '%s\n' "$marked" | sed 's/^/      /' >&2
  fi
  return 1
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail
  workspace_install_locked
fi
