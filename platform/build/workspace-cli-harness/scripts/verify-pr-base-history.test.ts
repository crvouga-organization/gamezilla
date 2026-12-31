import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { checked, isString } from './checked-shape';
import { listItems } from './workflow-yaml';
import { readYamlFixture, valueAt } from './yaml-fixture';

const steps = listItems(
  valueAt(
    readYamlFixture(
      join(import.meta.dirname, '../../../../.github/workflows/verify-pr.yml')
    ),
    'jobs',
    'verify-contracts',
    'steps'
  ),
  'steps'
);
const classify = checked(
  isString,
  valueAt(
    steps.find((step) => valueAt(step, 'id') === 'scope'),
    'run'
  ),
  'the step that lists the changed files'
);

const DEPTH = 16;
const person = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test'];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', [...person, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim();

function pullRequest(origin: string, mergesAfterwards: number) {
  mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(origin, 'checkout', '-q', '-b', 'change');
  writeFileSync(join(origin, 'README.md'), 'changed');
  git(origin, 'add', 'README.md');
  git(origin, 'commit', '-q', '-m', 'change');
  const head = git(origin, 'rev-parse', 'HEAD');
  git(origin, 'checkout', '-q', 'main');
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'base');
  const base = git(origin, 'rev-parse', 'HEAD');
  for (let merge = 0; merge < mergesAfterwards; merge++)
    git(origin, 'commit', '-q', '--allow-empty', '-m', `merge ${merge}`);
  git(origin, 'merge', '-q', '--no-ff', '-m', 'checked', 'change');
  return { base, head, checked: git(origin, 'rev-parse', 'HEAD') };
}

// regression: pr-checks-lost-the-base-of-an-older-pull-request
test.each([1, 40])(
  'a pull request is checked after %d later merges to main',
  (mergesAfterwards) => {
    const root = mkdtempSync(join(tmpdir(), 'pr-base-'));
    try {
      const origin = join(root, 'origin');
      const { base, head, checked } = pullRequest(origin, mergesAfterwards);
      const runner = join(root, 'runner');
      mkdirSync(runner);
      git(runner, 'init', '-q');
      git(runner, 'remote', 'add', 'origin', `file://${origin}`);
      git(runner, 'fetch', '-q', `--depth=${DEPTH}`, 'origin', checked);
      git(runner, 'checkout', '-q', checked);
      const output = join(root, 'output');
      execFileSync('bash', ['-c', classify], {
        cwd: runner,
        stdio: 'pipe',
        env: {
          PATH: process.env['PATH'],
          PR_BASE: base,
          PR_HEAD: head,
          RUNNER_TEMP: root,
          GITHUB_OUTPUT: output,
        },
      });
      expect(readFileSync(join(root, 'changed'), 'utf8')).toBe('README.md\0');
      expect(readFileSync(output, 'utf8')).toBe('docs=true\ninfra=false\n');
    } finally {
      removeTree(root, { whenLocked: 'leave' });
    }
  }
);
