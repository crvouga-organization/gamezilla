import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

// regression: release-vite-config-unresolvable-under-node
const COLD_NODE_START_MS = 60_000;

test(
  'the production Vite configuration resolves under Node, the runtime of vite build',
  () => {
    const publicDir = mkdtempSync(join(tmpdir(), 'product-public-'));
    try {
      const result = spawnSync(
        'node',
        [
          '--input-type=module',
          '-e',
          `
import { resolveConfig } from 'vite';
const config = await resolveConfig({ root: process.cwd() }, 'build', 'production');
process.stdout.write('plugins=' + config.plugins.length);
`,
        ],
        {
          cwd: resolve(import.meta.dirname, '..'),
          encoding: 'utf8',
          timeout: COLD_NODE_START_MS - 5_000,
          env: { ...process.env, PRODUCT_PUBLIC_DIR: publicDir },
        }
      );
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toMatch(/plugins=[1-9]\d*$/);
    } finally {
      removeTree(publicDir, { whenLocked: 'leave' });
    }
  },
  COLD_NODE_START_MS
);
