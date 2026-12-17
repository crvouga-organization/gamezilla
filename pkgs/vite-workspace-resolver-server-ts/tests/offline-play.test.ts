import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { offlinePlay } from '@pkgs/vite-workspace-resolver-server-ts/offline-play';
import { build } from 'vite';

test('a release with a hashed database worker saves only that copy for offline play', async () => {
  const root = mkdtempSync(join(tmpdir(), 'offline-play-'));
  const publicDir = join(root, 'public');
  mkdirSync(join(publicDir, 'sql-workers'), { recursive: true });
  for (const name of [
    'db-host-shared-worker.js',
    'sql-host.html',
    'sql-host.js',
    'sqlite-worker.js',
    'sqlite3.wasm',
  ])
    writeFileSync(join(publicDir, 'sql-workers', name), name);
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><script type="module" src="./entry.js"></script>'
  );
  writeFileSync(join(root, 'entry.js'), 'globalThis.opened = true;\n');
  try {
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      publicDir: false,
      plugins: [
        {
          name: 'hashed-worker',
          generateBundle() {
            for (const fileName of [
              'assets/sqlite-worker-0123456789abcdef.js',
              'assets/sqlite3-0123456789abcdef.wasm',
            ])
              this.emitFile({ type: 'asset', fileName, source: fileName });
          },
        },
        offlinePlay(publicDir),
      ],
    });
    const source = await Bun.file(join(root, 'dist/offline-play.js')).text();

    expect(source).toContain('"/assets/sqlite-worker-0123456789abcdef.js"');
    expect(source).toContain('"/assets/sqlite3-0123456789abcdef.wasm"');
    expect(source).toContain('"/sql-workers/db-host-shared-worker.js"');
    expect(source).not.toContain('"/sql-workers/sqlite-worker.js"');
    expect(source).not.toContain('"/sql-workers/sqlite3.wasm"');
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
