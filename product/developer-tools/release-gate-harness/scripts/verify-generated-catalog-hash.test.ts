import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  asArrayOf,
  asRecord,
  asString,
  requiredField,
} from '@platform/workspace-cli-harness/json-checks';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { readTurboTasks } from '@platform/workspace-cli-harness/turbo-config';

isolateGitFixtures();

const REPO = join(import.meta.dir, '../../../..');
const TASKS = [
  'ci:goals',
  'ci:i18n',
  'verify:brand-policy',
  'verify:rebrand',
] as const;

function fixture(root: string): void {
  const write = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value));
  mkdirSync(join(root, 'product/developer-tools/release-gate-harness'), {
    recursive: true,
  });
  mkdirSync(join(root, 'product/app-shell/app-root-shared/locales/en'), {
    recursive: true,
  });
  mkdirSync(join(root, 'product/games/connect-four/connect-four-client/src'), {
    recursive: true,
  });
  write('package.json', {
    name: 'fixture',
    packageManager: `bun@${Bun.version}`,
    workspaces: ['product/developer-tools/release-gate-harness'],
  });
  write('product/developer-tools/release-gate-harness/package.json', {
    name: '@product/release-gate-harness',
    scripts: Object.fromEntries(TASKS.map((name) => [name, 'echo check'])),
  });
  const policy = readTurboTasks(REPO);
  write('turbo.json', {
    tasks: Object.fromEntries(
      TASKS.map((name) => [
        name,
        {
          inputs: present(
            policy[`@product/release-gate-harness#${name}`],
            'policy[`@product/release-gate-harness#${name}`]'
          ).inputs,
          outputs: [],
        },
      ])
    ),
  });
  writeFileSync(join(root, 'bun.lock'), '');
  writeFileSync(
    join(root, '.gitignore'),
    'product/app-shell/app-root-shared/locales/*/messages.po\n'
  );
  writeFileSync(
    join(root, 'product/games/connect-four/connect-four-client/src/label.tsx'),
    'export const label = "Drop a disc";'
  );
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
}

function hashes(root: string): Record<string, string> {
  const result = execFileSync(
    process.execPath,
    [
      join(REPO, 'node_modules/turbo/bin/turbo'),
      'run',
      ...TASKS,
      '--framework-inference=false',
      '--dry=json',
      '--no-daemon',
    ],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const summary = asRecord(JSON.parse(result), 'turbo summary');
  const tasks = asArrayOf(asRecord)(summary['tasks'], 'turbo summary tasks');
  return Object.fromEntries(
    tasks.map((task) => [
      requiredField(task, 'taskId', asString, 'turbo summary task'),
      requiredField(task, 'hash', asString, 'turbo summary task'),
    ])
  );
}

// regression: verify-generated-catalog-timestamp-hash-drift
test('generated catalog timestamps do not change check hashes, but source copy does', () => {
  mkdirSync(join(REPO, '.cache'), { recursive: true });
  const root = mkdtempSync(join(REPO, '.cache/catalog-hash-'));
  try {
    fixture(root);
    const catalog = join(
      root,
      'product/app-shell/app-root-shared/locales/en/messages.po'
    );
    writeFileSync(catalog, '"POT-Creation-Date: 2026-11-30 06:30+0000\\n"');
    const planned = hashes(root);
    expect(Object.keys(planned)).toHaveLength(TASKS.length);
    writeFileSync(catalog, '"POT-Creation-Date: 2026-11-30 06:39+0000\\n"');
    expect(hashes(root)).toEqual(planned);
    writeFileSync(
      join(
        root,
        'product/games/connect-four/connect-four-client/src/label.tsx'
      ),
      'export const label = "Choose a column";'
    );
    const changed = hashes(root);
    for (const id of Object.keys(planned))
      expect(changed[id]).not.toBe(planned[id]);
  } finally {
    removeTree(root);
  }
});
