// @io-wall-ok timers
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { filesArriveFirst } from '@product/app-shell-vite-server/run-files-in-turns';
import { build, type Plugin } from 'vite';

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
  resolve: (url: string) =>
    new URL(url, 'https://games.example').href
      .replace('rules.js', 'rules-release.js')
      .replace('_virtual_part.js', 'part-release.js'),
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
    define: { 'import.meta.resolve': 'globalThis.app.resolve' },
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

test('the browser waits for the mapped release files before loading a part', async () => {
  const opened = app.openGame();
  await Bun.sleep(5);
  expect([...new Set(asked)].sort()).toEqual([
    '_virtual_game.js',
    'rules-release.js',
  ]);
  expect(evaluated).toEqual([]);
  await filesArrive();
  await opened;
  expect(evaluated).toEqual(['rules', 'game after rules']);
});

test('the browser resolves a single-file part through the import map too', async () => {
  asked.length = 0;
  evaluated.length = 0;
  const opened = app.openPart();
  await Bun.sleep(5);
  expect(asked).toEqual(['part-release.js']);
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
