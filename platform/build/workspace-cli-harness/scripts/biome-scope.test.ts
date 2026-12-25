import { describe, expect, test } from 'bun:test';

import {
  dependencyClosure,
  directDependencies,
  scopedBiomeConfig,
  workspaceDeps,
} from './biome-scope';

const packages = new Map([
  ['@platform/a', { dir: 'platform/db/a', deps: ['@platform/b'] }],
  [
    '@platform/b',
    { dir: 'platform/db/b', deps: ['@platform/c', '@platform/a'] },
  ],
  ['@platform/c', { dir: 'platform/db/c', deps: [] }],
  ['@product/d', { dir: 'product/play/d', deps: ['@platform/a'] }],
]);

describe('dependencyClosure', () => {
  test('follows declared deps transitively, through cycles', () => {
    expect([...dependencyClosure(packages, 'platform/db/a')].sort()).toEqual([
      'platform/db/a',
      'platform/db/b',
      'platform/db/c',
    ]);
  });

  test('a leaf keeps only itself', () => {
    expect([...dependencyClosure(packages, 'platform/db/c')]).toEqual([
      'platform/db/c',
    ]);
  });
});

describe('directDependencies', () => {
  test('includes self and direct deps while excluding transitive deps', () => {
    expect([...directDependencies(packages, 'product/play/d')].sort()).toEqual([
      'platform/db/a',
      'product/play/d',
    ]);
    expect([...directDependencies(packages, 'platform/db/a')].sort()).toEqual([
      'platform/db/a',
      'platform/db/b',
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
          '**/product/play/d/src/**/*.ts',
          '!**/platform/db/b/src/skip.ts',
          '!**/tests/**',
        ],
      },
      {
        path: './pkgs-only.grit',
        includes: ['**/platform/db/b/src/**/*.ts'],
      },
    ],
  };

  test('strips foreign workspace globs and drops unmatched or JSON-only plugins', () => {
    const pruned = scopedBiomeConfig(
      rootConfig,
      ['platform/db/a', 'platform/db/b', 'product/play/d'],
      new Set(['product/play/d']),
      { targetDir: 'product/play/d', files: ['product/play/d/src/index.ts'] }
    );
    expect(pruned.plugins).toEqual([
      './bare.grit',
      {
        path: './client.grit',
        includes: [
          '**/apps/**/*.tsx',
          '**/product/play/d/src/**/*.ts',
          '!**/tests/**',
        ],
      },
    ]);

    const jsonOnly = scopedBiomeConfig(
      rootConfig,
      ['platform/db/a', 'platform/db/b', 'product/play/d'],
      new Set(['platform/db/a']),
      { targetDir: 'platform/db/a', files: ['platform/db/a/package.json'] }
    );
    expect(jsonOnly.plugins).toEqual([]);
  });
});

describe('scopedBiomeConfig', () => {
  test('force-ignores every package outside the closure, keeping the rest', () => {
    const root = { root: true, files: { includes: ['**', '!!**/dist'] } };
    const config = scopedBiomeConfig(
      root,
      ['platform/db/c', 'product/play/d', 'platform/db/a'],
      new Set(['platform/db/a'])
    );
    expect(config).toEqual({
      root: true,
      files: {
        includes: ['**', '!!**/dist', '!!platform/db/c', '!!product/play/d'],
      },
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

describe('include order', () => {
  const pruned = (includes: readonly string[], file: string) =>
    scopedBiomeConfig(
      { plugins: [{ path: './x.grit', includes }] },
      ['platform/db/a'],
      new Set(['platform/db/a']),
      { targetDir: 'platform/db/a', files: [file] }
    ).plugins;
  const includes = [
    '**/*.ts',
    '!**/*-harness/**',
    '**/platform/db/a/test-harness/scripts/**',
  ];

  test('an entry after an exclusion takes a file back', () => {
    expect(
      pruned(includes, 'platform/db/a/test-harness/scripts/run.ts')
    ).toHaveLength(1);
  });

  test('a file only an exclusion matches last stays out', () => {
    expect(pruned(includes, 'platform/db/a/test-harness/src/run.ts')).toEqual(
      []
    );
  });
});
