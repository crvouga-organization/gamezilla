import { expect, test } from 'bun:test';
import {
  COMPILE_WHILE_DOWNLOADING,
  compileWhileDownloading,
} from '@product/app-shell-vite-server/compile-while-downloading';
import { buildSources } from './virtual-build';

const APP: Readonly<Record<string, string>> = {
  'virtual:entry': `globalThis.start = () => import('virtual:main');`,
  'virtual:shared': 'export const shared = globalThis.now();',
  'virtual:main': `import { shared } from 'virtual:shared';
globalThis.shown = shared;
globalThis.open = () => import('virtual:settings');`,
  'virtual:settings': `import { shared } from 'virtual:shared';
export const settings = [shared];`,
};

// regression: first-press-compiles-the-screen
test('the start and every later screen are compiled while they download, not when they are first drawn', async () => {
  const files = await buildSources(
    APP,
    ['shared'],
    [compileWhileDownloading()]
  );
  const marked = files.filter((file) =>
    file.code.startsWith(`${COMPILE_WHILE_DOWNLOADING}\n`)
  );
  expect(marked.map((file) => file.fileName).sort()).toEqual([
    '_virtual_entry.js',
    '_virtual_main.js',
    '_virtual_settings.js',
    'shared.js',
  ]);
  expect(files).toHaveLength(marked.length);
});
