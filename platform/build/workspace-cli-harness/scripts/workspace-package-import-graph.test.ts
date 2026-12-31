import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import {
  cycleGroups,
  packageEdges,
  packageReport,
  REPO_ROOT,
} from './workspace-package-import-graph';

isolateGitFixtures();

test('dependency reports separate a shared dependency from mutually dependent packages', () => {
  const graph = new Map([
    ['shell', ['a', 'clock']],
    ['a', ['b']],
    ['b', ['a', 'clock']],
    ['clock', []],
    ['unused', []],
  ]);
  expect(cycleGroups(graph)).toEqual([['a', 'b']]);
  expect(packageReport(graph, 'clock')).toEqual({
    name: 'clock',
    dependencies: [],
    dependents: ['b', 'shell'],
  });
  expect(() => packageReport(graph, 'typo')).toThrow(
    'Unknown workspace package'
  );
});

// regression: package-graph-reports-test-import-as-production
test('the source graph excludes verification edges and includes side-effect imports', () => {
  const cache = join(REPO_ROOT, '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'package-graph-'));
  const files = {
    'package.json': '{"workspaces":["apps/*","product/*/*","platform/*/*"]}',
    'apps/a/package.json': JSON.stringify({
      name: '@apps/a',
      devDependencies: { '@product/test': 'workspace:*' },
    }),
    'product/play/test/package.json': '{"name":"@product/test"}',
    'platform/db/time/package.json': '{"name":"@platform/time"}',
    'apps/a/src/boot.ts':
      "import '@platform/time/init'; export { type Clock } from '@product/test/types';",
    'apps/a/src/boot.test.ts': "import '../../../product/play/test/helper';",
  };
  try {
    for (const [path, text] of Object.entries(files)) {
      const file = join(root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '.'], { cwd: root });
    expect(packageEdges(root, 'src').get('@apps/a')).toEqual([
      '@platform/time',
    ]);
    expect(packageEdges(root, 'all').get('@apps/a')).toEqual([
      '@platform/time',
      '@product/test',
    ]);
    expect(packageEdges(root, 'declared').get('@apps/a')).toEqual([
      '@product/test',
    ]);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});
