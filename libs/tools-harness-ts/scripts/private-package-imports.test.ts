import { expect, test } from 'bun:test';
import {
  privatePackageImports,
  type WorkspaceExports,
} from './private-package-imports';

const dir = 'libs/consumer-client-ts';
const workspace = new Map<string, WorkspaceExports>([
  [
    '@pkgs/conditional-shared-ts',
    { exports: { types: './types.d.ts', default: './runtime.js' } },
  ],
  ['@pkgs/array-shared-ts', { exports: ['./src/index.ts', './index.js'] }],
  [
    '@pkgs/widget-client-ts',
    {
      exports: {
        './widget': './src/widget.ts',
        './fixtures/*': './fixtures/*.ts',
        './fixtures/private': null,
        './fixtures/internal/*': null,
      },
    },
  ],
]);
const apply = (path: string, text: string) =>
  privatePackageImports({ dir, files: [{ path, text }], workspace });
const access = 'import "../../../pkgs/widget-client-ts/private/helper"';

test('private paths are rejected in fixtures, scripts and production modules', () => {
  for (const path of [
    'tests/old.ts',
    'scripts/new.ts',
    'src/new.ts',
    'src/old.example.tsx',
    'src/old.stories.tsx',
  ]) {
    expect(apply(path, access)).toHaveLength(1);
  }
  expect(apply('src/new.ts', 'import "./sub/../local"')).toEqual([]);
  expect(
    apply(
      'scripts/new.ts',
      'import "../node_modules/@pkgs/widget-client-ts/private/helper"'
    )
  ).toHaveLength(1);
  expect(
    apply(
      'scripts/new.ts',
      String.raw`require("\x2e\x2e/../../pkgs/widget-client-ts/private/helper")`
    )
  ).toHaveLength(1);
});

test('named workspace paths use declared exports and cannot traverse out of them', () => {
  for (const name of ['widget', 'fixtures/shared/nested'])
    expect(
      apply('scripts/test.ts', `export * from "@pkgs/widget-client-ts/${name}"`)
    ).toEqual([]);
  for (const name of [
    'src/widget',
    'private',
    'fixtures/private',
    'fixtures/internal/nested',
    'fixtures/../../outside',
  ])
    expect(
      apply('scripts/test.ts', `require("@pkgs/widget-client-ts/${name}")`)
    ).toHaveLength(1);
});

test('root conditional and array exports admit the package only', () => {
  for (const pkg of ['conditional', 'array']) {
    expect(apply('src/x.ts', `import "@pkgs/${pkg}-shared-ts"`)).toEqual([]);
    expect(
      apply('src/x.ts', `import "@pkgs/${pkg}-shared-ts/index"`)
    ).toHaveLength(1);
  }
});

test('deployment reaches the worker operation through its package export', () => {
  // regression: deploy-scripts-bypass-infra-package
  const check = (text: string) =>
    privatePackageImports({
      dir: 'apps/product-ts',
      files: [{ path: 'scripts/deploy.ts', text }],
      workspace: new Map([
        [
          '@libs/infra-server-ts',
          { exports: { './worker-deploy': './scripts/worker-deploy.ts' } },
        ],
      ]),
    });
  expect(
    check(
      "import { deployWorker } from '../../../libs/infra-server-ts/scripts/worker-deploy';"
    )
  ).toHaveLength(1);
  expect(
    check("import { deployWorker } from '@libs/infra-server-ts/worker-deploy';")
  ).toEqual([]);
});
