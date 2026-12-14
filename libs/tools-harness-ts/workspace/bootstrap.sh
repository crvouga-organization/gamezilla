#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
. "$(dirname "${BASH_SOURCE[0]}")/install.sh"

if ! "$WORKSPACE_PATH/libs/tools-harness-ts/workspace/setup.sh" </dev/null >/dev/null 2>&1; then
  echo "Workspace setup failed. Run mise run setup for diagnostics." >&2
  exit 1
fi
workspace_activate_tools
exec bun "$WORKSPACE_PATH/libs/secrets-server-ts/scripts/workspace-auth.ts" --apply
