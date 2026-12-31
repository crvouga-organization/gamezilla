import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { parseShape, shape, text } from '@product/infra-server/wire-shape';
import { runWrangler } from '../scripts/wrangler-cli';

test('runWrangler executes the workspace wrangler binary even when wrangler is absent from PATH', async () => {
  const nodeBin = Bun.which('node');
  if (!nodeBin) throw new Error('Node is required for the Wrangler CLI test');

  const { version: expectedVersion } = parseShape(
    shape({ version: text }),
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, '../node_modules/wrangler/package.json'),
        'utf8'
      )
    ),
    'wrangler package.json'
  );

  const pathDir = mkdtempSync(join(tmpdir(), 'worker-deploy-path-'));
  try {
    symlinkSync(nodeBin, join(pathDir, 'node'));
    expect(Bun.which('node', { PATH: pathDir })).toBe(join(pathDir, 'node'));
    expect(Bun.which('wrangler', { PATH: pathDir })).toBeNull();

    const result = await runWrangler('0'.repeat(32), ['--version'], {
      CI: 'true',
      HOME: pathDir,
      TMPDIR: pathDir,
      PATH: pathDir,
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(expectedVersion);
  } finally {
    removeTree(pathDir);
  }
}, 30_000);
