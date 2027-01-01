import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { checked, isString } from './checked-shape';
import { listItems } from './workflow-yaml';
import { readYamlFixture, valueAt } from './yaml-fixture';

isolateGitFixtures();

const SCHEMA =
  'product/app-shell/app-shell-server/scripts/verify-schema-evolution.ts';
const STEP = 'Check schema evolution';

const command = checked(
  isString,
  valueAt(
    listItems(
      valueAt(
        readYamlFixture(
          join(
            import.meta.dirname,
            '../../../../.github/workflows/verify-schema-evolution.yml'
          )
        ),
        'jobs',
        'schema',
        'steps'
      ),
      'schema steps'
    ).find((step) => valueAt(step, 'name') === STEP),
    'run'
  ),
  'the Release step that checks schema evolution'
);

function release(commits: number, checkpoint = '') {
  const dir = mkdtempSync(join(tmpdir(), 'release-schema-base-'));
  try {
    const bin = join(dir, 'bin');
    const log = join(dir, 'calls.log');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'bun'),
      `#!/usr/bin/env bash\necho "$1 \${PR_BASE-unset}" >> ${JSON.stringify(log)}\n`
    );
    chmodSync(join(bin, 'bun'), 0o755);
    const git = (...args: string[]) =>
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: dir,
        encoding: 'utf8',
      }).stdout.trim();
    git('init', '-q');
    const workflow = '.github/workflows/verify-schema-evolution.yml';
    const snapshot = 'product/app-shell/app-shell-server/schema-snapshot.json';
    mkdirSync(join(dir, '.github/workflows'), { recursive: true });
    mkdirSync(join(dir, 'product/app-shell/app-shell-server'), {
      recursive: true,
    });
    for (let index = 0; index < commits; index += 1) {
      if (index === 1) writeFileSync(join(dir, workflow), 'name: Check');
      writeFileSync(join(dir, snapshot), String(index));
      git('add', '.');
      git('commit', '-q', '--allow-empty', '-m', `commit ${index}`);
    }
    const run = spawnSync('bash', ['-ec', command], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}:${process.env['PATH'] ?? ''}`,
        BEFORE: checkpoint ? git('rev-parse', checkpoint) : '',
        GITHUB_SHA: git('rev-parse', 'HEAD'),
      },
    });
    const calls = run.status === 0 ? readFileSync(log, 'utf8') : '';
    return {
      status: run.status,
      first: git('rev-list', '--max-parents=0', 'HEAD'),
      parent: commits > 1 ? git('rev-parse', 'HEAD^') : '',
      previous: commits > 2 ? git('rev-parse', 'HEAD~2') : '',
      calls: calls.trim().split('\n').sort(),
    };
  } finally {
    removeTree(dir);
  }
}

// regression: release-schema-compared-to-itself
test('The asynchronous check compares the schema with the commit before the released one', () => {
  const { status, parent, calls } = release(2);
  expect(status).toBe(0);
  expect(parent).toMatch(/^[0-9a-f]{40}$/);
  expect(calls).toEqual([`${SCHEMA} ${parent}`].sort());
});

test('The asynchronous check stops instead of comparing the schema with itself when the parent is missing', () => {
  expect(release(1).status).not.toBe(0);
});

test('schema verification spans every change since its last successful run', () => {
  const { calls, previous } = release(4, 'HEAD~2');
  expect(calls).toEqual([`${SCHEMA} ${previous}`]);
});

test('a missing or unreachable checkpoint replays every change since the workflow was introduced', () => {
  for (const checkpoint of ['', 'a'.repeat(40)]) {
    const { calls, first } = release(4, checkpoint);
    expect(calls).toEqual([`${SCHEMA} ${first}`]);
  }
});

test('a repeat verification on the same revision still compares against a prior schema', () => {
  const { calls, parent } = release(4, 'HEAD');
  expect(calls).toEqual([`${SCHEMA} ${parent}`]);
});
