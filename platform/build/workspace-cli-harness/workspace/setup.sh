#!/usr/bin/env bash
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
. "$(dirname "${BASH_SOURCE[0]}")/system.sh"
. "$(dirname "${BASH_SOURCE[0]}")/install.sh"
echo "==> mise install"
if ! workspace_system "${1:-all}"; then
  echo "!!! mise install failed" >&2
  exit 1
fi
"$(dirname "${BASH_SOURCE[0]}")/git-config.sh"
workspace_warn_unmerged
if [ "${1:-all}" = runtime ]; then
  export WORKSPACE_RUNTIME_INSTALL=1
else
  export WORKSPACE_RUNTIME_INSTALL=0
fi
if ! workspace_install_is_current || workspace_needs_full_generation; then
  workspace_install
fi
echo "==> setup complete; run ./platform/build/workspace-cli-harness/workspace/run.sh"
