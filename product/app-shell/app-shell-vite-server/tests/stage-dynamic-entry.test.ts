import { expect, test } from 'bun:test';
import type { PreloadChunk } from '@pkgs/vite-workspace-resolver-server-ts/preload-dynamic-entry';
import {
  deferredEntryStages,
  dynamicEntryStages,
  openingPreloads,
} from '@pkgs/vite-workspace-resolver-server-ts/stage-dynamic-entry';

function chunk(
  fileName: string,
  overrides: Partial<PreloadChunk> = {}
): PreloadChunk {
  return {
    type: 'chunk',
    fileName,
    facadeModuleId: null,
    isEntry: false,
    isDynamicEntry: false,
    imports: [],
    ...overrides,
  };
}

const bundle = {
  'index.js': chunk('index.js', { isEntry: true, imports: ['startup.js'] }),
  'startup.js': chunk('startup.js'),
  'main.js': chunk('main.js', {
    facadeModuleId: '/repo/apps/product-ts/src/main.tsx',
    isDynamicEntry: true,
    imports: ['opening.js', 'vendor.js', 'startup.js'],
  }),
  'opening.js': chunk('opening.js', {
    imports: ['packages.js', 'startup.js'],
  }),
  'packages.js': chunk('packages.js', { imports: ['vendor.js'] }),
  'vendor.js': chunk('vendor.js'),
  'main.css': { type: 'asset' as const },
};

test('stages the chunks of the entry dependencies first, without what already ran', () => {
  expect(dynamicEntryStages({ bundle, entry: '/src/main.tsx' })).toEqual([
    'vendor.js',
    'packages.js',
    'opening.js',
  ]);
});

test('stages nothing when the build has no such dynamic entry', () => {
  expect(dynamicEntryStages({ bundle, entry: '/src/absent.tsx' })).toEqual([]);
});

test('HTML starts a bounded prefix of the opening in evaluation order', () => {
  const build = {
    ...bundle,
    'vendor.js': chunk('vendor.js', { code: 'v'.repeat(300_000) }),
    'packages.js': chunk('packages.js', { code: 'é'.repeat(150_000) }),
    'opening.js': chunk('opening.js', { code: 'app' }),
  };
  const tags = openingPreloads({
    bundle: build,
    entries: ['/src/main.tsx'],
    base: '/app/',
    html: '<link rel="modulepreload" href="/app/startup.js">',
    stages: ['vendor.js', 'vendor.js', 'packages.js', 'opening.js'],
  });
  expect(tags.map((tag) => tag.attrs?.['href'])).toEqual([
    '/app/main.js',
    '/app/vendor.js',
  ]);
});

test('preloads the actual import even if its implementation appears first', () => {
  const entry = '/src/search.tsx';
  const build = {
    'search.js': chunk('search.js', { moduleIds: [entry] }),
    'entry.js': chunk('entry.js', {
      isDynamicEntry: true,
      facadeModuleId: entry,
      imports: ['search.js'],
    }),
  };
  expect(
    deferredEntryStages({ bundle: build, entries: [entry], after: [] })
  ).toEqual([['search.js', 'entry.js']]);
});

test('preloads the boot groups and styles once without duplicating staged scripts', () => {
  const build = {
    ...bundle,
    'boot.js': chunk('boot.js', {
      moduleIds: ['/repo/runtime/boot.ts'],
      imports: ['packages.js', 'startup.js'],
      viteMetadata: { importedCss: new Set(['main.css']) },
    }),
    'sync.js': chunk('sync.js', {
      moduleIds: ['/repo/runtime/sync.ts'],
      imports: ['boot.js'],
    }),
    'lazy.js': chunk('lazy.js', { isDynamicEntry: true }),
  };
  const entry = '/src/main.tsx';
  const tags = openingPreloads({
    bundle: build,
    entries: [entry, '/runtime/boot.ts', '/runtime/sync.ts'],
    html: '<link rel="modulepreload" href="/app/startup.js">',
    stages: dynamicEntryStages({ bundle: build, entry }),
    base: '/app/',
  });
  expect(tags.map((tag) => tag.attrs?.['href'])).toEqual([
    '/app/main.js',
    '/app/boot.js',
    '/app/main.css',
    '/app/sync.js',
  ]);
});

test('stages the boot entries after the entry, and leaves a later load grouped by size', () => {
  const big = 'x'.repeat(90_000);
  const build = {
    ...bundle,
    'boot.js': chunk('boot.js', {
      moduleIds: ['/repo/runtime/boot.ts'],
      imports: ['packages.js'],
    }),
    'rules.js': chunk('rules.js', { code: big }),
    'art.js': chunk('art.js', { code: 'art' }),
    'games.js': chunk('games.js', {
      facadeModuleId: '/repo/runtime/games.ts',
      isDynamicEntry: true,
      imports: ['rules.js', 'art.js', 'boot.js'],
      code: big,
    }),
  };
  const stages = dynamicEntryStages({
    bundle: build,
    entry: '/src/main.tsx',
    boot: ['/runtime/boot.ts'],
  });
  expect(stages).toEqual(['vendor.js', 'packages.js', 'opening.js', 'boot.js']);
  expect(
    deferredEntryStages({
      bundle: build,
      entries: ['/runtime/games.ts'],
      after: stages,
    })
  ).toEqual([['art.js', 'rules.js'], ['games.js']]);
});

test('deferred styles travel once with their first script and stay out of opening', () => {
  const styles = { importedCss: new Set(['games.css']) };
  const build = {
    ...bundle,
    'board.js': chunk('board.js', { viteMetadata: styles }),
    'games.js': chunk('games.js', {
      facadeModuleId: '/repo/runtime/games.ts',
      isDynamicEntry: true,
      imports: ['board.js', 'vendor.js'],
      viteMetadata: styles,
    }),
  };
  const after = dynamicEntryStages({ bundle: build, entry: '/src/main.tsx' });
  expect(after).not.toContain('games.css');
  expect(
    deferredEntryStages({
      bundle: build,
      entries: ['/runtime/games.ts'],
      after,
    })
  ).toEqual([['board.js', 'games.css', 'games.js']]);
});
