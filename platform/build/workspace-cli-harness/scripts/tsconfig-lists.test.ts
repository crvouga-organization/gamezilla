import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { DESIGN_SYSTEM_PACKAGES } from './design-system-packages';
import {
  type AliasPackage,
  pathAliases,
  readAliasPackages,
  tierProject,
  tiers,
  tsconfigDrift,
} from './tsconfig-lists';
import { workspaceDirectories } from './workspace-globs';

function pkg(
  dir: string,
  name: string,
  over: Partial<AliasPackage> = {}
): AliasPackage {
  return {
    dir,
    name,
    category: 'isomorphic',
    language: 'typescript',
    exports: { './*': './src/*.ts' },
    sources: new Set(['a.ts']),
    ...over,
  };
}

describe('pathAliases', () => {
  test('gives TypeScript packages with source exports a wildcard by name', () => {
    const paths = pathAliases([
      pkg('product/games/pong/pong-shared', '@product/pong-shared'),
      pkg('platform/std/equal-shared', '@platform/equal-shared'),
      pkg('apps/client-swift', '@apps/client-swift', { language: 'swift' }),
      pkg('product/brand/brand-assets', '@product/brand-assets', {
        sources: new Set(),
      }),
    ]);
    expect(Object.entries(paths)).toEqual([
      ['@platform/equal-shared/*', ['./platform/std/equal-shared/src/*']],
      ['@product/pong-shared/*', ['./product/games/pong/pong-shared/src/*']],
    ]);
  });

  test('adds an exact alias only where the wildcard would miss the export', () => {
    const paths = pathAliases([
      pkg('apps/api', '@apps/api', {
        exports: {
          './worker': './src/server.ts',
          './room': './src/room.ts',
          './button': './src/button/index.tsx',
          './theme.css': './src/theme.css',
          './scripts/run': './scripts/run.ts',
          './*': ['./src/*.ts'],
        },
      }),
    ]);
    expect(paths).toEqual({
      '@apps/api/*': ['./apps/api/src/*'],
      '@apps/api/worker': ['./apps/api/src/server.ts'],
    });
  });

  test('leaves conditional subpaths to Bun even when the source matches the wildcard', () => {
    const adapter = pkg('platform/storage/adapter', '@platform/adapter', {
      exports: {
        './a': {
          types: './src/a.ts',
          bun: { browser: './.cache/browser/a.js', default: './src/a.ts' },
          default: './src/a.ts',
        },
        './*': './src/*.ts',
      },
    });
    expect(pathAliases([adapter])).toEqual({});
  });

  test('a design package keeps to the subpaths it exports', () => {
    const [dir = ''] = DESIGN_SYSTEM_PACKAGES;
    expect(pathAliases([pkg(dir, '@platform/design')])).toEqual({});
  });

  test('two workspaces with one name are refused', () => {
    expect(() =>
      pathAliases([pkg('platform/a/x', '@x'), pkg('platform/b/x', '@x')])
    ).toThrow('two workspaces are named @x');
  });
});

const client = { category: 'client' };
const ambient = (dirs: readonly [string, string, string, string, string]) => [
  pkg(dirs[0], '@platform/ts-reset-shared'),
  pkg(dirs[1], '@platform/ui-client', client),
  pkg(dirs[2], '@product/app-root-shared'),
  pkg(dirs[3], '@platform/bun-test-solid-client', client),
  pkg(dirs[4], '@apps/client', client),
];

test('derives the client globs from the manifests', () => {
  const packages = ambient([
    'platform/db/demo-reset',
    'platform/db/demo-ui-client',
    'product/play/demo-shell',
    'platform/db/demo-testing-client',
    'apps/demo-client',
  ]);
  const project = tierProject('platform', ['apps/*', 'platform/*/*'], packages);
  expect(project['include']).toEqual([
    'db/demo-reset/src/ts-reset.ts',
    'db/demo-testing-client/src/jest-dom.d.ts',
    '*/*-client/src/**/*.ts',
    '*/*-client/src/**/*.tsx',
  ]);
  expect(project['exclude']).toEqual(['*/*/node_modules/**']);
});

test('covers both package depths under a context tier', () => {
  const packages = [
    ...ambient([
      'platform/std/ts-reset-shared',
      'platform/ui/ui-client',
      'product/app-shell/app-shell-shared',
      'platform/testing/bun-test-solid-client',
      'apps/client',
    ]),
    pkg('product/games/pong/pong-client', '@product/pong-client', client),
    pkg('product/auth/auth-client', '@product/auth-client', client),
  ];
  const globs = ['product/*/*', 'product/games/*/*', 'platform/*/*'];
  const project = tierProject('product', globs, packages);
  expect(project['include']).toEqual([
    '../platform/std/ts-reset-shared/src/ts-reset.ts',
    '../platform/ui/ui-client/src/css-modules.d.ts',
    '../platform/ui/ui-client/src/lucide-icons.d.ts',
    '../platform/ui/ui-client/src/lingui-augmentation.ts',
    'app-shell/app-shell-shared/src/vite-env.d.ts',
    '*/*-client/src/**/*.ts',
    '*/*-client/src/**/*.tsx',
    'games/*/*-client/src/**/*.ts',
    'games/*/*-client/src/**/*.tsx',
  ]);
  expect(project['exclude']).toEqual([
    '*/*/node_modules/**',
    'games/*/*/node_modules/**',
  ]);
});

test('every tier but apps gets a project', () => {
  expect(
    tiers(['apps/*', 'product/*/*', 'product/games/*/*', 'platform/*/*'])
  ).toEqual(['product', 'platform']);
});

describe('a workspace with folders that hold no manifest', () => {
  const root = mkdtempSync(join(tmpdir(), 'tsconfig-lists-'));
  afterAll(() => removeTree(root, { whenLocked: 'leave' }));
  const write = (path: string, content: unknown) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(content));
  };
  write('package.json', {
    workspaces: ['product/*/*', 'product/games/*/*'],
  });
  write('product/games/pong/pong-shared/package.json', {
    name: '@product/pong-shared',
  });
  write('product/games/pong/pong-shared/src/a.ts', '');
  write('product/games/pong/specs/pong.feature', '');

  test('only folders with a manifest are workspaces', () => {
    expect(workspaceDirectories(root)).toEqual([
      'product/games/pong/pong-shared',
    ]);
    expect(readAliasPackages(root).map((p) => p.name)).toEqual([
      '@product/pong-shared',
    ]);
  });

  test('a file that does not exist yet is drift', () => {
    expect(
      tsconfigDrift(root, new Map([['tsconfig.paths.json', { a: 1 }]]))
    ).toEqual(['tsconfig.paths.json']);
  });
});

test('the generated files match the workspace manifests', () => {
  expect(
    tsconfigDrift(join(import.meta.dirname, '../../../..')),
    'run `bun run cache:sync`'
  ).toEqual([]);
});
