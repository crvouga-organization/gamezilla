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
  const asked: string[] = [];
  const lost = new Set<string>();
  const gone = new Set<string>();
  let open = (): Promise<unknown> => Promise.reject(new Error('Not started'));
  pretend('scheduler', yieldTurn && { yield: yieldTurn });
  pretend('window', {
    dispatchEvent: (event: Event) => reported.push(event.type),
  });
  const styles: EventTarget[] = [];
  const downloaded = new Set<string>();
  pretend('document', {
    getElementById: (id: string) => {
      if (!id.startsWith('downloaded-')) return null;
      const href = id.slice('downloaded-'.length);
      const file = new URL(href).pathname.split('/').at(-1) ?? '';
      return downloaded.has(file) ? { href } : null;
    },
    querySelector: () => null,
    getElementsByTagName: () => [],
    createElement: () => new EventTarget(),
    head: { appendChild: (link: EventTarget) => styles.push(link) },
  });
  pretend('fetch', (address: string) => {
    const file = new URL(address).pathname.split('/').at(-1) ?? '';
    asked.push(file);
    return lost.has(file)
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve(
          new Response(null, { status: gone.has(file) ? 404 : 200 })
        );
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
  return {
    reported,
    asked,
    lost,
    gone,
    styles,
    downloaded,
    open: () => open(),
  };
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

test('an already downloaded script runs in its turn without reading the body again', async () => {
  const page = await startPage(SCREEN);
  page.downloaded.add('pieces.js');
  await page.open();
  expect(page.asked).not.toContain('pieces.js');
  expect(page.asked).toContain('board.js');
  expect(page.happened).toEqual([
    'entry',
    'pieces',
    'rest',
    'board',
    'rest',
    'screen',
    'rest',
  ]);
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

// regression: browsers-remember-lost-downloads
test.each(['lost', 'gone'] as const)(
  'a file that is %s is never run, so asking for the screen again downloads it',
  async (how) => {
    const page = await startPage(SCREEN);
    page[how].add('board.js');
    await expect(page.open()).rejects.toThrow(
      'Failed to fetch dynamically imported module'
    );
    expect(page.happened).toEqual(['entry', 'pieces', 'rest']);
    expect(page.reported).toEqual(['vite:preloadError']);

    page[how].clear();
    expect(await page.open()).toHaveProperty('screen', ['board', 'pieces']);
    expect(page.asked.filter((file) => file === 'board.js')).toHaveLength(2);
    expect(page.asked.filter((file) => file === 'pieces.js')).toHaveLength(1);
  }
);

test('a screen in a single file is asked for before it runs, too', async () => {
  const page = await startPage({
    'virtual:entry': SCREEN['virtual:entry'] ?? '',
    'virtual:screen': `${tell('screen')}
export const screen = 'alone';`,
  });
  const [file] = await page.open().then(() => page.asked);
  expect(page.happened).toEqual(['entry', 'screen', 'rest']);
  expect(file).toMatch(/screen/);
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

const STYLED = {
  ...SCREEN,
  'virtual:screen': `import 'virtual:theme.css'; ${SCREEN['virtual:screen']}`,
  'virtual:theme.css': 'body { color: green }',
};

test('scripts download alongside styles but execute only after the styles arrive', async () => {
  const page = await startPage(STYLED);
  const opening = page.open();
  expect(page.styles).toHaveLength(1);
  expect(page.asked).toContain('board.js');
  expect(page.happened).toEqual(['entry']);
  page.styles[0]?.dispatchEvent(new Event('load'));
  await expect(opening).resolves.toHaveProperty('screen', ['board', 'pieces']);
});

test('a lost stylesheet prevents execution and can be requested again', async () => {
  const page = await startPage(STYLED);
  const opening = page.open();
  page.styles[0]?.dispatchEvent(new Event('error'));
  await expect(opening).rejects.toThrow('Unable to preload CSS');
  expect(page.happened).toEqual(['entry']);
  const retry = page.open();
  page.styles[1]?.dispatchEvent(new Event('load'));
  await expect(retry).resolves.toHaveProperty('screen', ['board', 'pieces']);
  expect(page.asked.filter((file) => file === 'board.js')).toHaveLength(1);
});
