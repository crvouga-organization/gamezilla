import { afterEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from './test-git';
import { typeCoverage } from './types-rest';

isolateGitFixtures();

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeTree(root);
});

const TC =
  'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';

test('lists the typed workspaces that the type batch leaves out', () => {
  const root = mkdtempSync(join(tmpdir(), 'reorg-types-'));
  roots.push(root);
  const write = (path: string, value: object) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(value));
  };
  const workspace = (name: string, tc: string | undefined, project: object) => {
    write(`product/${name}/package.json`, {
      name: `@product/${name}`,
      scripts: tc === undefined ? {} : { tc },
    });
    write(`product/${name}/tsconfig.tc.json`, project);
  };
  const shared = { extends: '../../tsconfig.base.json', include: ['src'] };
  write('package.json', { name: 'root', workspaces: ['product/*'] });
  write('tsconfig.base.json', { compilerOptions: { strict: true } });
  workspace('batched', TC, shared);
  workspace('custom-command', 'swift build', shared);
  workspace('custom-options', TC, {
    ...shared,
    compilerOptions: { strict: false },
  });
  workspace('untyped', undefined, shared);
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  expect(typeCoverage(root)).toEqual({
    workspaces: [
      'product/batched',
      'product/custom-command',
      'product/custom-options',
    ],
    rest: ['product/custom-command', 'product/custom-options'],
  });
});
