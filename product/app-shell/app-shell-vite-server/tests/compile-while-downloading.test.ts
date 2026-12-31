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

test('the files the app starts with are compiled while they download, others when they are called', async () => {
  const files = await buildSources(
    APP,
    ['shared'],
    [compileWhileDownloading(['virtual:main'])]
  );
  const marked = files.filter((file) =>
    file.code.startsWith(`${COMPILE_WHILE_DOWNLOADING}\n`)
  );
  expect(files).toHaveLength(4);
  expect(marked.map((file) => file.fileName).sort()).toEqual([
    '_virtual_entry.js',
    '_virtual_main.js',
    'shared.js',
  ]);
});

test('a start file that no longer exists stops the build of the page, not of a part', async () => {
  const start = compileWhileDownloading(['virtual:main', 'virtual:gone']);
  expect(await buildSources(APP, ['shared'], [start])).toHaveLength(4);
  const page = {
    ...APP,
    'virtual:page.html': `<script type="module">import 'virtual:entry';</script>`,
  };
  await expect(
    buildSources(page, ['shared'], [start], 'virtual:page.html')
  ).rejects.toThrow('The start no longer loads virtual:gone');
});
