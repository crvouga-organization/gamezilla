import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { verifyRuntimeCycles } from './verify-runtime-cycles';
import { REPO_ROOT } from './workspace-package-import-graph';

isolateGitFixtures();

function check(
  files: Record<string, string>,
  untracked: Record<string, string> = {}
): string {
  const cache = join(REPO_ROOT, '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'runtime-cycles-'));
  try {
    mkdirSync(join(root, 'platform'));
    for (const [path, text] of Object.entries({
      'package.json': '{"workspaces":["apps/*","product/*/*","platform/*/*"]}',
      'apps/a/package.json': JSON.stringify({
        name: '@apps/a',
        exports: { './*': ['./src/*.ts', './src/*/index.ts'] },
      }),
      'product/play/b/package.json':
        '{"name":"@product/b","exports":{"./value":"./src/value.ts"}}',
      ...files,
    })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '.'], { cwd: root });
    for (const [path, text] of Object.entries(untracked)) {
      writeFileSync(join(root, path), text);
    }
    return verifyRuntimeCycles(root);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
}

test('a new module closes a cycle before staging while ignored files stay out', () => {
  const files = {
    '.gitignore': 'generated.ts\n',
    'apps/a/src/a.ts': "import './b'; import './generated';",
  };
  const ignored = { 'apps/a/src/generated.ts': "import './a';" };
  expect(check(files, ignored)).toContain('0 module cycle groups');
  expect(() =>
    check(files, { ...ignored, 'apps/a/src/b.ts': "import './a';" })
  ).toThrow(/1 module cycle groups/);
});

test('a fixture can close a package cycle through different, individually acyclic modules', () => {
  expect(() =>
    check({
      'apps/a/src/value.ts': "export { b } from '@product/b/value';",
      'apps/a/src/leaf/index.ts': 'export const a = 1;',
      'product/play/b/src/value.ts': 'export const b = 2;',
      'product/play/b/tests/fixture.js': "import '@apps/a/leaf';",
    })
  ).toThrow(
    /1 package cycle groups[\s\S]*0 module cycle groups[\s\S]*@apps\/a, @product\/b/
  );
});

test('a literal dynamic import and a self export close a cycle across JavaScript and TypeScript', () => {
  expect(() =>
    check({
      'apps/a/src/leaf/index.ts':
        "export const load = () => import('../../worker.cjs');",
      'apps/a/worker.cjs': "module.exports = require('@apps/a/leaf');",
    })
  ).toThrow(
    /0 package cycle groups[\s\S]*1 module cycle groups[\s\S]*apps\/a\/src\/leaf\/index.ts, apps\/a\/worker.cjs/
  );
});

test('a direct JavaScript self-import fails the module check', () => {
  expect(() => check({ 'apps/a/src/self.js': "import './self.js';" })).toThrow(
    /1 module cycle groups[\s\S]*apps\/a\/src\/self.js/
  );
});

test('acyclic imports pass with type-only back references, computed targets and missing files', () => {
  const report = check({
    'apps/a/src/leaf/index.ts': "export { b } from '@product/b/value';",
    'apps/a/src/main.ts':
      "import './leaf'; import('./not-generated'); import(computed);",
    'product/play/b/src/value.ts':
      "export type { T } from '@apps/a/leaf'; export const b = 1;",
    'apps/a/src/types.d.ts': "import './types.d.ts';",
  });
  expect(report).toContain('1 intra-package edges, 0 module cycle groups');
  expect(report).toContain(
    '1 unresolved relative or self-package references\napps/a/src/main.ts -> ./not-generated'
  );
});
