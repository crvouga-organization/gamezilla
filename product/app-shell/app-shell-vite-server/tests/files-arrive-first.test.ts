// @io-wall-ok timers
import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { steadyChunkNames } from '@platform/vite-exports-server/steady-chunk-names';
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
  querySelectorAll: () => [],
  getElementsByTagName: () => [],
  createElement: () => ({ relList: { supports: () => true } }),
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

const ORIGIN = 'https://app.example.test';

function readImportMap(html: string): Map<string, string> {
  const source = /<script type="importmap">([^<]*)<\/script>/.exec(html)?.[1];
  const parsed: unknown = JSON.parse(source ?? '{}');
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('imports' in parsed) ||
    typeof parsed.imports !== 'object' ||
    parsed.imports === null ||
    Array.isArray(parsed.imports)
  ) {
    throw new Error('Expected an import map in index.html');
  }
  const map = new Map<string, string>();
  for (const [key, value] of Object.entries(parsed.imports)) {
    if (typeof value !== 'string') throw new Error('Expected a module path');
    map.set(key, value);
  }
  return map;
}

function writeSteadySources(projectRoot: string, revision: string): void {
  writeFileSync(
    join(projectRoot, 'index.html'),
    '<!doctype html><script type="module" src="./entry.js"></script>'
  );
  writeFileSync(
    join(projectRoot, 'entry.js'),
    `globalThis.app.openGame = () => import('./game.js');
globalThis.app.openPart = () => import('./part.js').then((m) => m.name);`
  );
  writeFileSync(
    join(projectRoot, 'game.css'),
    `.game { color: ${revision === 'first' ? 'red' : 'blue'}; }`
  );
  writeFileSync(
    join(projectRoot, 'rules.js'),
    `export const rules = ${JSON.stringify(revision)};`
  );
  writeFileSync(
    join(projectRoot, 'game.js'),
    `import './game.css';
import { rules } from './rules.js';
export const game = rules;`
  );
  writeFileSync(
    join(projectRoot, 'part.js'),
    `export const name = ${JSON.stringify(`part-${revision}`)};`
  );
}

async function buildSteadyProject(
  projectRoot: string,
  revision: string
): Promise<readonly string[]> {
  writeSteadySources(projectRoot, revision);
  const wallStub: Plugin = {
    name: 'wall-stub',
    enforce: 'pre',
    resolveId: (id) =>
      id === '@platform/ui-recovery-client/wall-arriving-files'
        ? `\0${id}`
        : null,
    load: (id) =>
      id === '\0@platform/ui-recovery-client/wall-arriving-files'
        ? 'export const fileArrives = (url) => globalThis.app.fileArrives(url);'
        : null,
  };
  await build({
    root: projectRoot,
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    plugins: [wallStub, steadyChunkNames(), filesArriveFirst()],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'rules',
                test: (id: string) => id.endsWith('/rules.js'),
              },
            ],
          },
        },
      },
    },
  });
  return readdirSync(join(projectRoot, 'dist/assets')).sort();
}

function stageRuntimeCopy(
  projectRoot: string,
  runtimeRoot: string,
  entryName: string
): void {
  const assetsDir = join(projectRoot, 'dist/assets');
  const outAssets = join(runtimeRoot, 'assets');
  mkdirSync(outAssets, { recursive: true });
  for (const fileName of readdirSync(assetsDir)) {
    if (!fileName.endsWith('.js')) continue;
    const raw = readFileSync(join(assetsDir, fileName), 'utf8');
    if (fileName === entryName && !raw.includes('import.meta.resolve'))
      throw new Error('Expected built entry to call import.meta.resolve');
    const chunkUrl = JSON.stringify(`${ORIGIN}/assets/${fileName}`);
    const patched = raw
      .replaceAll('import.meta.resolve', 'globalThis.app.resolve')
      .replaceAll('import.meta.url', chunkUrl);
    writeFileSync(join(outAssets, fileName), patched);
  }
}

function expectEmittedAssets(
  urls: readonly string[],
  emitted: ReadonlySet<string>
): void {
  for (const url of urls) {
    expect(url.startsWith('/assets/')).toBe(true);
    expect(emitted.has(url.slice('/assets/'.length))).toBe(true);
  }
}

function createSteadyApp(
  entryName: string,
  normalized: ReadonlyMap<string, string>,
  requested: string[]
) {
  return {
    openGame: (): Promise<unknown> => Promise.reject(new Error('unloaded')),
    openPart: (): Promise<unknown> => Promise.reject(new Error('unloaded')),
    resolve: (specifier: string): string => {
      const full = new URL(specifier, `${ORIGIN}/assets/${entryName}`).href;
      return normalized.get(full) ?? full;
    },
    fileArrives: (url: string): Promise<void> => {
      requested.push(url);
      return Promise.reject(new Error('stop-before-bring'));
    },
  };
}

function normalizeImportMap(html: string): Map<string, string> {
  const importMap = readImportMap(html);
  const remapped = [...importMap].filter(([key, value]) => key !== value);
  expect(remapped.length).toBeGreaterThanOrEqual(2);
  return new Map(
    [...importMap].map(([key, value]) => [
      new URL(key, ORIGIN).href,
      new URL(value, ORIGIN).href,
    ])
  );
}

test('steady chunk importmap keys are resolved before fileArrives', async () => {
  const projectRoot = mkdtempSync(join(tmpdir(), 'files-arrive-steady-'));
  const runtimeRoot = mkdtempSync(join(tmpdir(), 'files-arrive-runtime-'));
  const prevApp: unknown = Reflect.get(globalThis, 'app');
  try {
    await buildSteadyProject(projectRoot, 'first');
    const emitted = await buildSteadyProject(projectRoot, 'changed');
    const emittedSet = new Set(emitted);
    const html = readFileSync(join(projectRoot, 'dist/index.html'), 'utf8');
    const normalized = normalizeImportMap(html);
    const entryName = emitted.find(
      (name) => name.startsWith('index-') && name.endsWith('.js')
    );
    if (entryName === undefined) throw new Error('Expected entry bundle');
    stageRuntimeCopy(projectRoot, runtimeRoot, entryName);
    const requested: string[] = [];
    const steadyApp = createSteadyApp(entryName, normalized, requested);
    Object.assign(globalThis, { app: steadyApp });
    await import(join(runtimeRoot, 'assets', entryName));
    await expect(steadyApp.openGame()).rejects.toThrow('stop-before-bring');
    const gameUrls = [...new Set(requested)];
    expect(gameUrls.some((url) => url.endsWith('.js'))).toBe(true);
    expect(gameUrls.some((url) => url.endsWith('.css'))).toBe(true);
    expect(gameUrls.some((url) => url.includes('/assets/game-'))).toBe(true);
    expect(gameUrls.some((url) => url.includes('/assets/rules-'))).toBe(true);
    expectEmittedAssets(gameUrls, emittedSet);

    requested.length = 0;
    await expect(steadyApp.openPart()).rejects.toThrow('stop-before-bring');
    expect(requested).toHaveLength(1);
    expect(requested[0]?.startsWith('/assets/part-')).toBe(true);
    expectEmittedAssets(requested, emittedSet);
  } finally {
    Object.assign(globalThis, { app: prevApp });
    removeTree(projectRoot, { whenLocked: 'leave' });
    removeTree(runtimeRoot, { whenLocked: 'leave' });
  }
});
