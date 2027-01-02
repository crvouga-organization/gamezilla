import { expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { heldScreenScript } from '@platform/ui-recovery-client/held-screen';
import {
  clientBuild,
  releaseSignal,
} from '@product/app-shell-vite-server/release-signal';
import { build } from 'vite';

const FIRST = '1'.repeat(40);
const SECOND = '2'.repeat(40);

const bundle = (commit: string, hash: string, program = 'play()') => ({
  [`assets/index-${hash}.js`]: {
    type: 'chunk' as const,
    code: `import "./game-${hash}.js";build("${commit}");`,
  },
  [`assets/game-${hash}.js`]: { type: 'chunk' as const, code: program },
  'assets/logo.png': { type: 'asset' as const, source: new Uint8Array([1]) },
});

test('a release keeps its name until the program itself changes', () => {
  const first = clientBuild(bundle(FIRST, 'AAAAAAAA'), FIRST);
  expect(clientBuild(bundle(SECOND, 'BBBBBBBB'), SECOND)).toBe(first);
  expect(
    clientBuild(bundle(SECOND, 'BBBBBBBB', 'playBetter()'), SECOND)
  ).not.toBe(first);
  const files = bundle(FIRST, 'AAAAAAAA');
  files['assets/logo.png'] = { type: 'asset', source: new Uint8Array([2]) };
  expect(clientBuild(files, FIRST)).not.toBe(first);
});

test('the page and the published file name the same release', async () => {
  const root = mkdtempSync(join(tmpdir(), 'release-signal-'));
  writeFileSync(
    join(root, 'index.html'),
    '<!doctype html><html><head></head><body><script type="module" src="./entry.js"></script></body></html>'
  );
  writeFileSync(join(root, 'entry.js'), 'globalThis.opened = true;\n');
  try {
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [
        releaseSignal({ VITE_COMMIT_HASH: FIRST, GITHUB_RUN_NUMBER: '42' }),
      ],
    });
    const published = await Bun.file(join(root, 'dist/release.json')).json();
    expect(published).toMatchObject({ sequence: 42, commit: FIRST });
    const page = await Bun.file(join(root, 'dist/index.html')).text();
    expect(page).toContain(
      `<meta name="client-build" content="${published.client}.42">`
    );
    expect(page).toContain(`<script>${heldScreenScript()}</script>`);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
