import { expect, test } from 'bun:test';
import type { PreloadChunk } from '@pkgs/vite-workspace-resolver-server-ts/preload-dynamic-entry';
import { dynamicEntryStages } from '@pkgs/vite-workspace-resolver-server-ts/stage-dynamic-entry';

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
