import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gcDevOwner } from '@platform/dev-owner-server/dev-owner-gc';
import { removeTree } from '@platform/fs-server/remove-tree';

// regression: owned-command-package-cwd
test('owned package command resolves its relative Storybook configuration after reexec', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'owned-package-cwd-')));
  const cwd = join(root, 'product/developer-tools/storybook-harness');
  mkdirSync(join(cwd, 'storybook'), { recursive: true });
  writeFileSync(
    join(cwd, 'storybook/main.cjs'),
    'module.exports = "storybook-config-found";'
  );
  try {
    const result = spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'dev-owner-cwd-fixture.ts'), root],
      {
        cwd,
        encoding: 'utf8',
        timeout: 30000,
        env: { ...process.env, DEV_OWNER_ROOT: '', DEV_OWNER_BOOT: '' },
      }
    );
    expect(result.stderr).not.toContain('MODULE_NOT_FOUND');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('storybook-config-found');
  } finally {
    await gcDevOwner(root, true);
    removeTree(root, { whenLocked: 'leave' });
  }
}, 40000);
