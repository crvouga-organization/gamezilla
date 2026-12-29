// @io-wall-ok network
import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { type Plugin, preview } from 'vite';
import { uncompressedPreview } from '../scripts/uncompressed-preview';

const SCRIPT = `export const words = '${'word '.repeat(2_000)}';`;

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
});

async function servedScript(plugins: readonly Plugin[]) {
  const outDir = mkdtempSync(join(tmpdir(), 'uncompressed-preview-'));
  writeFileSync(
    join(outDir, 'index.html'),
    '<!doctype html><title>app</title>'
  );
  writeFileSync(join(outDir, 'app.js'), SCRIPT);
  const server = await preview({
    configFile: false,
    logLevel: 'silent',
    root: outDir,
    plugins: [...plugins],
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0 },
  });
  closing.push(async () => {
    await server.close();
    removeTree(outDir, { whenLocked: 'leave' });
  });
  const origin = server.resolvedUrls?.local[0];
  const answer = await fetch(`${origin}app.js`, {
    headers: { 'accept-encoding': 'gzip, deflate, br, zstd' },
  });
  return {
    encoding: answer.headers.get('content-encoding'),
    text: await answer.text(),
  };
}

// regression: test-server-takes-the-page-its-core
test('the built app is handed out as it is, not compressed for each browser', async () => {
  expect((await servedScript([])).encoding).toBe('gzip');
  expect(await servedScript([uncompressedPreview()])).toEqual({
    encoding: null,
    text: SCRIPT,
  });
});
