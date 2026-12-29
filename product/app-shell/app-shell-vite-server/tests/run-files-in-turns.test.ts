import { afterEach, expect, test } from 'bun:test';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { removeTree } from '@platform/fs-server/remove-tree';
import { runFilesInTurns } from '@product/app-shell-vite-server/run-files-in-turns';
import { skipLoadedPreloads } from '@product/app-shell-vite-server/skip-loaded-preloads';
import type { Plugin } from 'vite';
import { buildSources } from './virtual-build';

const tell = (name: string): string => `globalThis.happened.push('${name}');`;

const SCREEN: Readonly<Record<string, string>> = {
  'virtual:entry': `${tell('entry')}
globalThis.openScreen = () => import('virtual:screen');`,
  'virtual:pieces': `${tell('pieces')}
export const pieces = 'pieces';`,
  'virtual:board': `import { pieces } from 'virtual:pieces';
${tell('board')}
export const board = ['board', pieces];`,
  'virtual:screen': `import { board } from 'virtual:board';
${tell('screen')}
export const screen = board;`,
};
const APART = ['pieces', 'board'];

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();
});

function pretend(name: string, value: unknown): void {
  const before = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
  cleanups.push(() => {
    if (before === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, before);
  });
}

function pretendBrowser(yieldTurn: (() => Promise<void>) | undefined) {
  const reported: string[] = [];
  let open = (): Promise<unknown> => Promise.reject(new Error('Not started'));
  pretend('scheduler', yieldTurn && { yield: yieldTurn });
  pretend('window', {
    dispatchEvent: (event: Event) => reported.push(event.type),
  });
  pretend('document', {
    querySelector: () => null,
    getElementsByTagName: () => [],
    createElement: () => ({}),
    head: { appendChild: () => undefined },
  });
  Object.defineProperty(globalThis, 'openScreen', {
    configurable: true,
    set: (opened: typeof open) => {
      open = opened;
    },
  });
  cleanups.push(() => {
    Reflect.deleteProperty(globalThis, 'openScreen');
  });
  return { reported, open: () => open() };
}

async function startPage(
  sources: Readonly<Record<string, string>>,
  yields = true
) {
  const folder = await mkdtemp(join(tmpdir(), 'run-files-in-turns-'));
  cleanups.push(() => removeTree(folder, { whenLocked: 'leave' }));
  const plugins = [skipLoadedPreloads(), runFilesInTurns()];
  const files = await buildSources(sources, APART, plugins);
  for (const { fileName, code } of files)
    await Bun.write(join(folder, fileName), code);
  const first = files.find((file) => file.isEntry);
  if (first === undefined) throw new Error('Expected a first file');
  const happened: string[] = [];
  pretend('happened', happened);
  const rest = (): Promise<void> => {
    happened.push('rest');
    return Promise.resolve();
  };
  const page = pretendBrowser(yields ? rest : undefined);
  await import(pathToFileURL(join(folder, first.fileName)).href);
  return { ...page, happened };
}

// regression: screen-files-run-in-one-block
test('the files of a screen run one at a time, the needed ones first', async () => {
  const page = await startPage(SCREEN);
  expect(page.happened).toEqual(['entry']);
  expect(await page.open()).toHaveProperty('screen', ['board', 'pieces']);
  const once = ['entry', 'pieces', 'rest', 'board', 'rest', 'screen', 'rest'];
  expect(page.happened).toEqual(once);
  expect(await page.open()).toHaveProperty('screen', ['board', 'pieces']);
  expect(page.happened).toEqual(once);
});

test('a browser that cannot yield still opens the screen', async () => {
  const page = await startPage(SCREEN, false);
  expect(await page.open()).toHaveProperty('screen', ['board', 'pieces']);
  expect(page.happened).toEqual(['entry', 'pieces', 'board', 'screen']);
});

test('a file that breaks is reported like a failed download', async () => {
  const page = await startPage({
    ...SCREEN,
    'virtual:board': `${tell('board')}
throw new Error('broken board');
export const board = [];`,
  });
  await expect(page.open()).rejects.toThrow('broken board');
  expect(page.reported).toEqual(['vite:preloadError']);
  expect(page.happened).not.toContain('screen');
});

test('a changed download helper stops the build instead of losing the turns', async () => {
  const changed: Plugin = {
    name: 'changed-helper',
    transform: {
      order: 'pre',
      handler: (code, id) =>
        id.includes('preload-helper')
          ? code.replace('return baseModule()', 'return await baseModule()')
          : null,
    },
  };
  await expect(
    buildSources(SCREEN, APART, [changed, runFilesInTurns()])
  ).rejects.toThrow('The download helper no longer runs a screen once');
});
