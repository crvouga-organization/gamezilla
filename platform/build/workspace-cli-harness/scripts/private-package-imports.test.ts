import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  privatePackageImports,
  type WorkspaceExports,
} from './private-package-imports';
import { sourceOwner } from './workspace-model';

const dir = 'product/play/consumer-client';
const workspace = new Map<string, WorkspaceExports>([
  [
    '@platform/conditional-shared',
    { exports: { types: './types.d.ts', default: './runtime.js' } },
  ],
  ['@platform/array-shared', { exports: ['./src/index.ts', './index.js'] }],
  [
    '@platform/widget-client',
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
  privatePackageImports({
    owner: fixtureOwner,
    dir,
    files: [{ path, text }],
    workspace,
  });
const access = 'import "../../../../platform/db/widget-client/private/helper"';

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
      'import "../node_modules/@platform/widget-client/private/helper"'
    )
  ).toHaveLength(1);
  expect(
    apply(
      'scripts/new.ts',
      String.raw`require("\x2e\x2e/../../../platform/db/widget-client/private/helper")`
    )
  ).toHaveLength(1);
});

test('named workspace paths use declared exports and cannot traverse out of them', () => {
  for (const name of ['widget', 'fixtures/shared/nested'])
    expect(
      apply(
        'scripts/test.ts',
        `export * from "@platform/widget-client/${name}"`
      )
    ).toEqual([]);
  for (const name of [
    'src/widget',
    'private',
    'fixtures/private',
    'fixtures/internal/nested',
    'fixtures/../../outside',
  ])
    expect(
      apply('scripts/test.ts', `require("@platform/widget-client/${name}")`)
    ).toHaveLength(1);
});

test('root conditional and array exports admit the package only', () => {
  for (const pkg of ['conditional', 'array']) {
    expect(apply('src/x.ts', `import "@platform/${pkg}-shared"`)).toEqual([]);
    expect(
      apply('src/x.ts', `import "@platform/${pkg}-shared/index"`)
    ).toHaveLength(1);
  }
});

test('deployment reaches the worker operation through its package export', () => {
  // regression: deploy-scripts-bypass-infra-package
  const check = (text: string) =>
    privatePackageImports({
      owner: fixtureOwner,
      dir: 'apps/stack',
      files: [{ path: 'scripts/deploy.ts', text }],
      workspace: new Map([
        [
          '@product/infra-server',
          { exports: { './worker-deploy': './scripts/worker-deploy.ts' } },
        ],
      ]),
    });
  expect(
    check(
      `import { deployWorker } from '${posix.relative('apps/stack/scripts', 'product/infrastructure/infra-server/scripts/worker-deploy')}';`
    )
  ).toHaveLength(1);
  expect(
    check("import { deployWorker } from '@product/infra-server/worker-deploy';")
  ).toEqual([]);
});

test.each([
  ['apps/stack', 'deployment'],
  ['product/infrastructure/infra-server', 'infrastructure'],
  ['platform/ui/ui-catalog-client', 'catalog'],
  ['platform/ui/ui-devtools-client', 'devtools'],
])('former private imports in %s are rejected', (consumer, edges) => {
  const fixture = posix.join(
    import.meta.dir,
    'private-edge-fixtures',
    edges + '.edges'
  );
  const cases = readFileSync(fixture, 'utf8').trim().split('\n');
  for (const line of cases) {
    const [path, target] = line.split(' -> ');
    if (!path || !target) throw new Error('Malformed private import fixture');
    const owner = present(sourceOwner(target), target).name;
    const specifier = posix.relative(
      posix.join(consumer, posix.dirname(path)),
      target
    );
    const violations = privatePackageImports({
      owner: fixtureOwner,
      dir: consumer,
      files: [{ path, text: 'import ' + JSON.stringify(specifier) }],
      workspace: new Map([[owner, {}]]),
    });
    expect(violations, line).toHaveLength(1);
    expect(violations[0]).toContain('reaches into ' + owner);
  }
});

function fixtureOwner(path: string) {
  const [tier, , name] = path.split('/');
  return sourceOwner(path) ?? { name: `@${tier}/${name}` };
}
