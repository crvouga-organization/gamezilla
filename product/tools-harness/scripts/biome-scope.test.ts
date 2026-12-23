import { describe, expect, test } from 'bun:test';

import {
  dependencyClosure,
  directDependencies,
  scopedBiomeConfig,
  workspaceDeps,
} from './biome-scope';

const packages = new Map([
  ['@platform/a', { dir: 'platform/a', deps: ['@platform/b'] }],
  ['@platform/b', { dir: 'platform/b', deps: ['@platform/c', '@platform/a'] }],
  ['@platform/c', { dir: 'platform/c', deps: [] }],
  ['@product/d', { dir: 'product/d', deps: ['@platform/a'] }],
]);

describe('dependencyClosure', () => {
  test('follows declared deps transitively, through cycles', () => {
    expect([...dependencyClosure(packages, 'platform/a')].sort()).toEqual([
      'platform/a',
      'platform/b',
      'platform/c',
    ]);
  });

  test('a leaf keeps only itself', () => {
    expect([...dependencyClosure(packages, 'platform/c')]).toEqual(['platform/c']);
  });
});

describe('directDependencies', () => {
  test('includes self and direct deps while excluding transitive deps', () => {
    expect([...directDependencies(packages, 'product/d')].sort()).toEqual([
      'product/d',
      'platform/a',
    ]);
    expect([...directDependencies(packages, 'platform/a')].sort()).toEqual([
      'platform/a',
      'platform/b',
    ]);
  });
});

describe('scopedBiomeConfig plugin pruning', () => {
  const rootConfig = {
    root: true,
    files: { includes: ['**'] },
    plugins: [
      './bare.grit',
      {
        path: './client.grit',
        includes: [
          '**/apps/**/*.tsx',
          '**/product/d/src/**/*.ts',
          '!**/platform/b/src/skip.ts',
          '!**/tests/**',
        ],
      },
      {
        path: './pkgs-only.grit',
        includes: ['**/platform/b/src/**/*.ts'],
      },
    ],
  };

  test('strips foreign workspace globs and drops unmatched or JSON-only plugins', () => {
    const pruned = scopedBiomeConfig(
      rootConfig,
      ['platform/a', 'platform/b', 'product/d'],
      new Set(['product/d']),
      { targetDir: 'product/d', files: ['product/d/src/index.ts'] }
    );
    expect(pruned.plugins).toEqual([
      './bare.grit',
      {
        path: './client.grit',
        includes: ['**/apps/**/*.tsx', '**/product/d/src/**/*.ts', '!**/tests/**'],
      },
    ]);

    const jsonOnly = scopedBiomeConfig(
      rootConfig,
      ['platform/a', 'platform/b', 'product/d'],
      new Set(['platform/a']),
      { targetDir: 'platform/a', files: ['platform/a/package.json'] }
    );
    expect(jsonOnly.plugins).toEqual([]);
  });
});

describe('scopedBiomeConfig', () => {
  test('force-ignores every package outside the closure, keeping the rest', () => {
    const root = { root: true, files: { includes: ['**', '!!**/dist'] } };
    const config = scopedBiomeConfig(
      root,
      ['platform/c', 'product/d', 'platform/a'],
      new Set(['platform/a'])
    );
    expect(config).toEqual({
      root: true,
      files: { includes: ['**', '!!**/dist', '!!product/d', '!!platform/c'] },
    });
  });
});

describe('workspaceDeps', () => {
  test('keeps workspace: versions from both dependency maps', () => {
    expect(
      workspaceDeps({
        dependencies: { '@platform/a': 'workspace:*', zod: 'catalog:' },
        devDependencies: { '@platform/b': 'workspace:^' },
      })
    ).toEqual(['@platform/a', '@platform/b']);
  });
});
