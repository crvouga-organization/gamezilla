import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';

import {
  dependencyClosure,
  directDependencies,
  scopedBiomeConfig,
  workspaceDeps,
  writeBiomeScope,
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

test('cached configs keep plugin paths and ignore rules relative to the checkout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'biome-scope-'));
  try {
    const source =
      'export const A = () => <div id="a" accessibilityElementsHidden />;';
    const file = 'screen.tsx';
    writeFileSync(join(dir, file), source);
    mkdirSync(join(dir, 'skipped'));
    writeFileSync(join(dir, 'skipped', file), source);
    copyFileSync(
      join(import.meta.dir, '../biome-plugins/no-a11y-elements-hidden.grit'),
      join(dir, 'rule.grit')
    );
    const path = writeBiomeScope(dir, 'fixture', {
      root: true,
      files: { includes: ['**', '!!skipped'] },
      linter: { rules: { recommended: false } },
      plugins: [{ path: './rule.grit', includes: ['**/*.tsx'] }],
    });
    expect(dirname(path)).toBe(join(dir, '.cache'));
    const result = spawnSync(
      join(import.meta.dir, '../../../../node_modules/.bin/biome'),
      ['lint', '--config-path=' + path, file, 'skipped/' + file],
      { cwd: dir, encoding: 'utf8' }
    );
    const output = result.stdout + result.stderr;
    expect(result.status).toBe(1);
    expect(output).toContain('Do not use accessibilityElementsHidden');
    expect(output).not.toContain('skipped/screen.tsx');
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});
