#!/usr/bin/env bash
# From the repository root, benchmark a committed tree without touching live outputs.
set -euo pipefail
revision=$(git rev-parse --verify "${1:-HEAD}^{tree}")
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
bun_dir=$(dirname "$(mise which bun)")
node_dir=$(dirname "$(mise which node)")
export PATH="$bun_dir:$node_dir:$PATH"
export TURBO_UI=false TURBO_CACHE_DIR="$scratch/cache" TURBO_CACHE=local:rw
export PRODUCT_IDENTITY_MODE=fixture LINGUI_EXTRACT_CACHE_DIR="$scratch/lingui"
unset PRODUCT_IDENTITY_JSON TURBO_TOKEN TURBO_FORCE
mkdir "$scratch/repo"
git archive "$revision" | tar -x -C "$scratch/repo"
cd "$scratch/repo"
git init -q
git add -A
bun install --frozen-lockfile --ignore-scripts >"$scratch/install.log"
failures=0
measure() {
  local label=$1 expected=$2 log="$scratch/run.log" actual
  echo "== $label (wall time informational)"
  time bun run postinstall >"$log" 2>&1 || { tail -30 "$log"; exit 1; }
  actual=$(sed -n 's/: cache miss, executing .*//p' "$log" | LC_ALL=C sort | paste -sd, -)
  grep -E '^( Tasks|Cached):' "$log"
  echo "executed=${actual:-none}"
  if [[ "$expected" != '*' && "$actual" != "$expected" ]]; then
    echo "expected=${expected:-none}" >&2
    failures=1
  fi
}
measure clean '*'
grep -Eq '^Cached: +0 cached, 11 total' "$scratch/run.log" || failures=1
catalog=docs/STEPS_CATALOG.md
cp "$catalog" "$scratch/catalog"
measure warm ''
measure steady ''
rm "$catalog"
measure missing ''
cmp "$catalog" "$scratch/catalog"
rm pkgs/ui-root-client-ts/src/theme.css
measure missing-theme '//:task:spec:inputs,@libs/games-harness-ts:generate:feature-variants'
git diff --quiet -- pkgs/ui-root-client-ts/src/theme.css || failures=1
printf '\n' >>README.md
measure unrelated ''
printf '\n' >>libs/tools-harness-ts/scripts/step-registration-globs.ts
measure catalog-tool '//:task:spec:catalog'
printf '\n' >>libs/harness-ts/scripts/plan-json-guards.ts
measure manifest-tool '//:task:spec:inputs,@libs/games-harness-ts:generate:feature-variants'
exit "$failures"
