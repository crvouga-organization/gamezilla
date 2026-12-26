import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// regression: lingui-stack-trace-node-import
test('Node can load the production Lingui plugin from a workspace directory', () => {
  const result = spawnSync(
    'node',
    [
      '--input-type=module',
      '-e',
      "const plugin = await import('@product/app-shell-vite-server/lingui-macro'); if (plugin.linguiMacro().name !== 'lingui-macro') process.exit(1);",
    ],
    { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' }
  );
  expect(result.status, result.stderr).toBe(0);
});
