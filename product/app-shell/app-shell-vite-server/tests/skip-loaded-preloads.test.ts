import { expect, test } from 'bun:test';
import {
  loadedWith,
  scriptsNeededFirst,
  skipLoadedPreloads,
} from '@product/app-shell-vite-server/skip-loaded-preloads';
import type { Plugin } from 'vite';
import { buildSources } from './virtual-build';

const SOURCES: Readonly<Record<string, string>> = {
  'virtual:entry': `import { shared } from 'virtual:shared';
globalThis.shown = shared;
globalThis.open = () => import('virtual:game');`,
  'virtual:shared': 'export const shared = globalThis.now();',
  'virtual:rules': 'export const rules = globalThis.now();',
  'virtual:game': `import { shared } from 'virtual:shared';
import { rules } from 'virtual:rules';
export const game = [shared, rules];`,
};

async function preloadsOfTheEntry(
  plugins: readonly Plugin[]
): Promise<readonly string[]> {
  const files = await buildSources(SOURCES, ['shared', 'rules'], plugins);
  const entry = files.find((file) => file.isEntry);
  if (entry === undefined) throw new Error('Missing entry chunk');
  const listed = /m\.f=\[([^\]]*)\]/.exec(entry.code)?.[1] ?? '';
  return [...listed.matchAll(/"(?:\.\/)?([^"]+)"/g)].map(
    (match) => match[1] ?? ''
  );
}

test('a dynamic import preloads only the scripts its caller has not loaded', async () => {
  expect(await preloadsOfTheEntry([])).toContain('shared.js');
  const listed = await preloadsOfTheEntry([skipLoadedPreloads()]);
  expect(listed).toContain('rules.js');
  expect(listed.some((name) => name.includes('game'))).toBe(true);
  expect(listed).not.toContain('shared.js');
});

test('the loaded set follows static imports through cycles and missing files', () => {
  const bundle = {
    'a.js': { type: 'chunk', imports: ['b.js', 'gone.js'] },
    'b.js': { type: 'chunk', imports: ['a.js'] },
    'c.js': { type: 'chunk', imports: ['a.js'] },
  } as const;
  expect([...loadedWith(bundle, 'a.js')].sort()).toEqual([
    'a.js',
    'b.js',
    'gone.js',
  ]);
});

test('scripts are listed after the ones they need, and stylesheets keep their places', () => {
  const bundle = {
    'screen.js': { type: 'chunk', imports: ['board.js', 'cards.js'] },
    'board.js': { type: 'chunk', imports: ['pieces.js'] },
    'pieces.js': { type: 'chunk' },
    'cards.js': { type: 'chunk' },
    'screen.css': { type: 'asset' },
    'board.css': { type: 'asset' },
  } as const;
  expect(
    scriptsNeededFirst(bundle, [
      'screen.js',
      'screen.css',
      'board.js',
      'board.css',
      'pieces.js',
      'cards.js',
    ])
  ).toEqual([
    'pieces.js',
    'screen.css',
    'board.js',
    'board.css',
    'cards.js',
    'screen.js',
  ]);
});

test('scripts that need each other are each listed once', () => {
  const bundle = {
    'a.js': { type: 'chunk', imports: ['b.js'] },
    'b.js': { type: 'chunk', imports: ['a.js'] },
    'c.js': { type: 'chunk', imports: ['a.js'] },
  } as const;
  expect(scriptsNeededFirst(bundle, ['c.js', 'b.js', 'a.js']).sort()).toEqual([
    'a.js',
    'b.js',
    'c.js',
  ]);
});

test('a selected language is imported once without a separate preload', async () => {
  const files = await buildSources(
    {
      'virtual:entry':
        "globalThis.load = () => import('virtual:language-catalogue-pl');",
      'virtual:language-catalogue-pl': "export const message = 'Język';",
    },
    ['language-catalogue-pl'],
    [skipLoadedPreloads()]
  );
  const entry = files.find((file) => file.isEntry);
  expect(entry?.code.match(/language-catalogue-pl\.js/g)).toHaveLength(1);
});
