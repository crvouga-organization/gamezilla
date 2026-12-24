import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  contextSpecPath,
  contextSpecPaths,
  productSpecFile,
  specFolder,
  specFolders,
  specKeyPath,
  specTreeFiles,
  specTreeRoots,
} from '@platform/conformance-server/spec-locations';
import {
  isSpecPath,
  PRODUCT_SPEC_FILE_NAMES,
  specKey,
} from '@platform/conformance-shared/spec-paths';
import { removeTree } from '@platform/fs-server/remove-tree';

const roots: string[] = [];

function repo(files: readonly string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'spec-locations-'));
  roots.push(root);
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  }
  return root;
}

afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});

const under = (folder: string, files: readonly string[]) =>
  files.map((file) => `${folder}/${file}`);
const CURRENT_ROOT = 'specs';
const placed = (home: string) => `${home}/${CURRENT_ROOT}`;

const CURRENT = under(CURRENT_ROOT, [
  'conformance.yaml',
  'journeys.yaml',
  'product.machine.json',
  'ubiquitous-language.yml',
  'auth/sign-in.feature',
  'auth/ubiquitous-language.yml',
  'developer-tools/checkpoints.feature',
  'journeys/reopening.feature',
  'pong/access.dmn',
  'pong/pong-rally.feature',
]);
const PLACED = [
  ...under(placed('platform/auth'), [
    'sign-in.feature',
    'ubiquitous-language.yml',
  ]),
  ...under(placed('product/developer-tools'), [
    'checkpoints.feature',
    'conformance.yaml',
    'product.machine.json',
  ]),
  ...under(placed('product/games/pong'), ['access.dmn', 'pong-rally.feature']),
  ...under(placed('product/journeys'), ['journeys.yaml', 'reopening.feature']),
  ...under(placed('product/shared-kernel'), ['ubiquitous-language.yml']),
];
const PACKAGES = [
  'platform/auth/server-ts/package.json',
  'product/games/pong/client-ts/package.json',
  'product/brand/shared-ts/src/specs.ts',
];

const LAYOUTS = [
  {
    name: 'specs/<context>',
    files: CURRENT,
    pong: `${CURRENT_ROOT}/pong`,
    auth: `${CURRENT_ROOT}/auth`,
    roots: ['specs'],
  },
  {
    name: 'product and platform folders',
    files: PLACED,
    pong: 'product/games/pong/specs',
    auth: 'platform/auth/specs',
    roots: [
      'platform/auth/specs',
      'product/developer-tools/specs',
      'product/games/pong/specs',
      'product/journeys/specs',
      'product/shared-kernel/specs',
    ],
  },
] as const;

describe.each([...LAYOUTS])('spec locations in $name', (layout) => {
  const root = () => repo([...layout.files, ...PACKAGES]);

  test('every context with specs is listed once, by its id', () => {
    expect(specFolders(root()).map(({ context }) => context)).toEqual([
      'auth',
      'developer-tools',
      'journeys',
      'pong',
    ]);
  });

  test('a context id leads to its folder and its files', () => {
    const at = root();
    expect(specFolder(at, 'pong')).toBe(layout.pong);
    expect(specFolder(at, 'auth')).toBe(layout.auth);
    expect(contextSpecPath(at, 'pong', 'x.qnt')).toBe(`${layout.pong}/x.qnt`);
    expect(specKeyPath(at, 'pong/access.dmn')).toBe(
      `${layout.pong}/access.dmn`
    );
    expect(contextSpecPaths(at, 'pong', '.feature')).toEqual([
      `${layout.pong}/pong-rally.feature`,
    ]);
  });

  test('product-wide files are found and never counted as a context file', () => {
    const at = root();
    for (const name of PRODUCT_SPEC_FILE_NAMES)
      expect(layout.files.some((f) => f === productSpecFile(at, name))).toBe(
        true
      );
    expect(contextSpecPaths(at, 'developer-tools').map(specKey)).toEqual([
      'developer-tools/checkpoints.feature',
    ]);
    expect(contextSpecPaths(at, 'journeys').map(specKey)).toEqual([
      'journeys/reopening.feature',
    ]);
  });

  test('the whole spec tree is every spec file and nothing else', () => {
    const at = root();
    expect(specTreeRoots(at)).toEqual([...layout.roots]);
    expect(specTreeFiles(at)).toEqual([...layout.files].sort());
    expect(layout.files.every(isSpecPath)).toBe(true);
    expect(PACKAGES.some(isSpecPath)).toBe(false);
  });
});

test('a half-moved repository resolves each context where it is', () => {
  const pong = placed('product/games/pong');
  const [conformance = ''] = under(placed('product/developer-tools'), [
    'conformance.yaml',
  ]);
  const at = repo([
    ...under(CURRENT_ROOT, ['auth/sign-in.feature', 'journeys.yaml']),
    ...under(pong, ['pong-rally.feature']),
    conformance,
  ]);
  expect(specFolders(at)).toEqual([
    { context: 'auth', path: `${CURRENT_ROOT}/auth` },
    { context: 'pong', path: pong },
  ]);
  expect(productSpecFile(at, 'journeys.yaml')).toBe(
    `${CURRENT_ROOT}/journeys.yaml`
  );
  expect(productSpecFile(at, 'conformance.yaml')).toBe(conformance);
});

test('a context present in both layouts resolves to specs/ alone', () => {
  const at = repo([
    ...under(CURRENT_ROOT, ['pong/pong-rally.feature']),
    ...under(placed('product/games/pong'), ['pong-rally.feature']),
  ]);
  expect(specFolders(at)).toEqual([
    { context: 'pong', path: `${CURRENT_ROOT}/pong` },
  ]);
});

test('a context without specs has no folder and no files', () => {
  const at = repo(under(CURRENT_ROOT, ['pong/pong-rally.feature']));
  expect(specFolder(at, 'brand')).toBeNull();
  expect(contextSpecPaths(at, 'brand')).toEqual([]);
});
