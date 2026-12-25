// @io-wall-ok process filesystem environment
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

const hooks = join(import.meta.dirname, '../workspace');
export const DEV = 'bun run --silent dev -- --web-port 5800 --keep-data';
export const INSTALL = 'bun install --frozen-lockfile';
export const RUNTIME_INSTALL = `${INSTALL} --ignore-scripts`;
export const RUNTIME_PREPARE = [RUNTIME_INSTALL, 'bun run generate:runtime'];
export const DEFERRED_SETUP = ['bun run ffmpeg:install', 'bun run generate'];
export const STOP =
  'bun platform/build/workspace-cli-harness/scripts/kill-dev-stack.ts';

const checkouts: string[] = [];
export function removeCheckouts(): void {
  for (const dir of checkouts.splice(0))
    removeTree(dir, { whenLocked: 'leave' });
}

export function writeExecutable(path: string, body: string): void {
  writeFileSync(path, body, { mode: 0o755 });
}

function writeFakeTools(dir: string): void {
  mkdirSync(join(dir, '.bin'));
  writeExecutable(
    join(dir, '.bin/bun'),
    '#!/usr/bin/env bash\n' +
      'if [[ "$1" == */workspace-globs.ts ]]; then exec "$WORKSPACE_TEST_BUN" "$@"; fi\n' +
      'if [ -n "${WORKSPACE_RUN_TEST_RECORD_UI:-}" ]; then\n' +
      '  printf "bun %s TURBO_UI=%s\\n" "$*" "${TURBO_UI-}" >> "$WORKSPACE_RUN_TEST_CALLS"\n' +
      'else\n' +
      '  printf "bun %s\\n" "$*" >> "$WORKSPACE_RUN_TEST_CALLS"\n' +
      'fi\n' +
      'if [ "$1" = "apps/stack/scripts/dev-reuse.ts" ]; then exit "${WORKSPACE_RUN_TEST_REUSE:-1}"; fi\n' +
      'if [ "$*" = "run generate" ] && [ "${WORKSPACE_RUN_TEST_GENERATE:-ok}" = fail ]; then exit 1; fi\n' +
      'if [ "$*" = "run generate:runtime" ] && [ "${WORKSPACE_RUN_TEST_RUNTIME_GENERATE:-ok}" = fail ]; then exit 1; fi\n' +
      'if [ "$1" = "install" ]; then\n' +
      '  echo "bun: resolving packages" >&2\n' +
      '  [ "${WORKSPACE_RUN_TEST_INSTALL:-ok}" != "fail" ] || exit 1\n' +
      '  if [ -L node_modules/.bun/stale-link ]; then\n' +
      '    echo "EEXIST: File exists: failed to symlink dependencies for package: @babel/helper-module-transforms@7.29.7 (symlink)" >&2\n' +
      '    exit 1\n' +
      '  fi\n' +
      '  mkdir -p node_modules/.bin\n' +
      '  printf "#!/usr/bin/env bash\\nprintf \\"turbo %%s\\\\n\\" \\"\\$*\\" >> \\"\\$WORKSPACE_RUN_TEST_CALLS\\"\\n" > node_modules/.bin/turbo\n' +
      '  chmod +x node_modules/.bin/turbo\n' +
      '  [ "${WORKSPACE_RUN_TEST_INSTALL:-ok}" != "partial" ] || exit 1\n' +
      'fi\n'
  );
  writeExecutable(
    join(dir, '.bin/git'),
    '#!/usr/bin/env bash\n' +
      'case "$*" in\n' +
      '  "config --get core.hooksPath")\n' +
      '    [ "${WORKSPACE_RUN_TEST_HOOKS:-}" = "present" ] && exit 0\n' +
      '    exit 1 ;;\n' +
      '  "rev-parse --git-path hooks")\n' +
      '    printf "%s\\n" "$PWD/.git/hooks" ;;\n' +
      '  "diff --name-only --diff-filter=U -z")\n' +
      '    printf "%s" "${WORKSPACE_RUN_TEST_UNMERGED:-}" | tr "\\n" "\\0" ;;\n' +
      '  *"rev-parse --path-format=absolute --git-common-dir"*)\n' +
      '    if [ -n "${WORKSPACE_RUN_TEST_ROOT:-}" ]; then\n' +
      '      printf "%s\\n" "$WORKSPACE_RUN_TEST_ROOT/.git"\n' +
      '    fi ;;\n' +
      'esac\n'
  );
  writeExecutable(
    join(dir, '.bin/mise'),
    '#!/usr/bin/env bash\n' +
      'if [ -n "${WORKSPACE_RUN_TEST_RECORD_SYSTEM:-}" ]; then\n' +
      '  printf "mise %s\\n" "$*" >> "$WORKSPACE_RUN_TEST_CALLS"\n' +
      'fi\n' +
      'if [ "$1" = "env" ]; then printf \'export PATH="%s:$PATH"\\n\' "$PWD/.tools"; fi\n' +
      'if [ "$1" = "ls" ]; then printf "%b" "${WORKSPACE_RUN_TEST_MISSING-bun  1.4.3 (missing)  mise.toml  1.4.3\\n}"; fi\n' +
      'if [ "$1" = "install" ] && [ "${WORKSPACE_RUN_TEST_SYSTEM:-ok}" != "ok" ]; then exit 1; fi\n' +
      'if [ "$1" = "install" ] && [ -n "${WORKSPACE_RUN_TEST_PROMPT:-}" ] && read -r answer; then exit 94; fi\n' +
      '[ "$1" = "install" ] && echo "mise: downloading $*"\n' +
      'exit 0\n'
  );
}

function copyHooks(dir: string) {
  cpSync(hooks, join(dir, 'platform/build/workspace-cli-harness/workspace'), {
    recursive: true,
  });
  mkdirSync(join(dir, 'platform/build/workspace-cli-harness/scripts'), {
    recursive: true,
  });
  cpSync(
    join(import.meta.dirname, 'workspace-globs.ts'),
    join(dir, 'platform/build/workspace-cli-harness/scripts/workspace-globs.ts')
  );
}

export function checkout(prefix = 'workspace-run-') {
  mkdirSync(join(import.meta.dirname, '../.cache'), { recursive: true });
  const dir = mkdtempSync(join(import.meta.dirname, '../.cache', prefix));
  checkouts.push(dir);
  const calls = join(dir, '.calls');
  copyHooks(dir);
  writeFakeTools(dir);
  mkdirSync(join(dir, 'apps/stack'), { recursive: true });
  mkdirSync(join(dir, '.cache'), { recursive: true });
  writeFileSync(join(dir, 'bun.lock'), '{}\n');
  writeFileSync(join(dir, 'mise.toml'), '[tools]\nbun = "1.4.3"\n');
  writeFileSync(
    join(dir, 'package.json'),
    '{"name":"root","workspaces":["apps/*"]}\n'
  );
  writeFileSync(join(dir, 'apps/stack/package.json'), '{"name":"app"}\n');
  const script = (name: string, args: readonly string[] = []) => {
    return (env: Record<string, string> = {}, input?: string) => {
      rmSync(calls, { force: true });
      const result = spawnSync(
        'bash',
        [
          join(dir, 'platform/build/workspace-cli-harness/workspace', name),
          ...args,
        ],
        {
          encoding: 'utf8',
          input,
          env: {
            ...process.env,
            HOME: join(dir, 'home'),
            ...env,
            PATH: `${join(dir, '.bin')}:/usr/bin:/bin`,
            VITE_PORT: '5800',
            WORKSPACE_RUN_TEST_CALLS: calls,
            WORKSPACE_TEST_BUN: process.execPath,
          },
        }
      );
      const recorded = existsSync(calls) ? readFileSync(calls, 'utf8') : '';
      return {
        ...result,
        calls: recorded.split('\n').filter((line) => line.length > 0),
      };
    };
  };
  return {
    dir,
    run: script('run.sh'),
    restart: script('run.sh', ['--restart']),
    setup: script('setup.sh'),
    bootstrap: script('bootstrap.sh'),
    prepare: script('prepare.sh'),
    teardown: script('teardown.sh'),
    port: script('port.sh'),
    step: (name: string) => script('step.sh', [name]),
  };
}
