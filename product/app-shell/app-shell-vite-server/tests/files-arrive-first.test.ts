// @io-wall-ok timers
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { filesArriveFirst } from '@product/app-shell-vite-server/run-files-in-turns';
import { skipLoadedPreloads } from '@product/app-shell-vite-server/skip-loaded-preloads';
import { build, type Plugin } from 'vite';
import { buildSources } from './virtual-build';

const SOURCES: Readonly<Record<string, string>> = {
  'virtual:entry': `globalThis.app.openGame = () => import('virtual:game');
globalThis.app.openPart = () => import('virtual:part').then((part) => part.name);`,
  'virtual:rules': `export const rules = globalThis.app.evaluate('rules');`,
  'virtual:part': `export const name = globalThis.app.evaluate('part');`,
  'virtual:game': `import { rules } from 'virtual:rules';
export const game = globalThis.app.evaluate('game after ' + rules);`,
  '@platform/ui-recovery-client/wall-arriving-files':
    'export const fileArrives = (url) => globalThis.app.fileArrives(url);',
};

const sources: Plugin = {
  name: 'virtual-sources',
  enforce: 'pre',
  resolveId: (id) => (id in SOURCES ? `\0${id}` : null),
  load: (id) => SOURCES[id.slice(1)] ?? null,
};

const noPage = {
  querySelector: () => null,
  getElementsByTagName: () => [],
  createElement: () => ({}),
  head: { appendChild: () => undefined },
};

const asked: string[] = [];
const evaluated: string[] = [];
const waiting: (() => void)[] = [];
const app = {
  openLanguage: (): Promise<unknown> => Promise.reject(new Error('not built')),
  openGame: (): Promise<unknown> => Promise.reject(new Error('not built')),
  openPart: (): Promise<unknown> => Promise.reject(new Error('not built')),
  evaluate: (name: string): string => {
    evaluated.push(name);
    return name;
  },
  fileArrives: (url: string): Promise<void> => {
    asked.push(basename(url));
    return new Promise((arrived) => {
      waiting.push(arrived);
    });
  },
};

async function filesArrive(): Promise<void> {
  await Bun.sleep(0);
  for (const arrived of waiting.splice(0)) arrived();
}

const root = mkdtempSync(join(tmpdir(), 'files-arrive-first-'));

beforeAll(async () => {
  await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [sources, filesArriveFirst()],
    build: {
      outDir: root,
      rolldownOptions: {
        input: 'virtual:entry',
        output: {
          chunkFileNames: '[name].js',
          entryFileNames: 'entry.js',
          codeSplitting: {
            groups: [{ name: 'rules', test: /virtual:rules/ }],
          },
        },
      },
    },
  });
  Object.assign(globalThis, { app, document: noPage });
  await import(join(root, 'entry.js'));
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'app');
  Reflect.deleteProperty(globalThis, 'document');
  removeTree(root, { whenLocked: 'leave' });
});

test('the browser loads a part only after every file of it has arrived', async () => {
  const opened = app.openGame();
  await Bun.sleep(5);
  expect([...new Set(asked)].sort()).toEqual(['_virtual_game.js', 'rules.js']);
  expect(evaluated).toEqual([]);
  await filesArrive();
  await opened;
  expect(evaluated).toEqual(['rules', 'game after rules']);
});

test('the only file of a small part is awaited as well', async () => {
  asked.length = 0;
  evaluated.length = 0;
  const opened = app.openPart();
  await Bun.sleep(5);
  expect(asked).toEqual(['_virtual_part.js']);
  expect(evaluated).toEqual([]);
  await filesArrive();
  expect(await opened).toBe('part');
});

test('a build with another preload helper is refused', async () => {
  const other: Plugin = {
    name: 'another-helper',
    enforce: 'pre',
    load: (id) =>
      id === '\0vite/preload-helper.js'
        ? 'export { load as __vitePreload } from "elsewhere";'
        : null,
  };
  const attempt = build({
    configFile: false,
    logLevel: 'silent',
    plugins: [other, sources, filesArriveFirst()],
    build: { write: false, rolldownOptions: { input: 'virtual:entry' } },
  });
  await expect(attempt).rejects.toThrow('preload helper of Vite has changed');
});

test('a language catalogue loads by import without a second request from the web helper', async () => {
  const files = await buildSources(
    {
      'virtual:entry':
        "globalThis.app.openLanguage = () => import('virtual:language-catalogue-pl');",
      'virtual:language-catalogue-pl': "export const message = 'Język';",
      '@platform/ui-recovery-client/wall-arriving-files':
        'export const fileArrives = (url) => globalThis.app.fileArrives(url);',
    },
    ['language-catalogue-pl'],
    [skipLoadedPreloads(), filesArriveFirst()]
  );
  for (const file of files)
    await Bun.write(join(root, file.fileName), file.code);
  const first = files.find((file) => file.isEntry);
  if (!first) throw new Error('Expected a first file');
  await import(join(root, first.fileName));
  asked.length = 0;
  const opened = app.openLanguage();
  await filesArrive();
  expect(await opened).toHaveProperty('message', 'Język');
  expect(asked).toEqual([]);
});
