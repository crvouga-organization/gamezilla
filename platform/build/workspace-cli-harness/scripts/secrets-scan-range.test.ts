import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import {
  countScannedCommits,
  scheduledSecretsRange,
  secretsScanRange,
} from './secrets-scan-range';

isolateGitFixtures();

const HEAD = 'h'.repeat(40);
const BASE = 'b'.repeat(40);
const MAIN_TIP = 'm'.repeat(40);

function git(mergeBase: string | undefined) {
  const calls: string[] = [];
  const run = (args: readonly string[]) => {
    calls.push(args.join(' '));
    if (args[0] === 'rev-parse') return HEAD;
    return mergeBase;
  };
  return { run, calls };
}

test('a local branch scans the commits it adds over origin/main', () => {
  const { run, calls } = git(BASE);
  expect(secretsScanRange({}, run)).toBe(`${BASE}..${HEAD}`);
  expect(calls).toContain(`merge-base origin/main ${HEAD}`);
});

test('a pull request resolves the same range from the PR shas', () => {
  const { run, calls } = git(BASE);
  const env = { GH_EVENT: 'pull_request', PR_BASE: MAIN_TIP, PR_HEAD: HEAD };
  expect(secretsScanRange(env, run)).toBe(`${BASE}..${HEAD}`);
  expect(calls).toEqual([`merge-base ${MAIN_TIP} ${HEAD}`]);
});

test('a head with no commits of its own scans its tip', () => {
  const { run } = git(HEAD);
  expect(secretsScanRange({ GITHUB_EVENT_NAME: 'push' }, run)).toBe(
    `${HEAD}~1..${HEAD}`
  );
});

test('a missing base ref falls back to the tip', () => {
  const { run } = git(undefined);
  expect(secretsScanRange({}, run)).toBe(`${HEAD}~1..${HEAD}`);
});

// regression: a-release-scanned-no-commit-for-secrets
test('a range without a commit to scan is refused instead of passing', () => {
  expect(countScannedCommits('base..head', () => '3')).toBe(3);
  for (const answer of [undefined, '0', 'fatal: ambiguous argument'])
    expect(() => countScannedCommits('head~1..head', () => answer)).toThrow(
      'holds no commit to scan'
    );
});

test('scheduled scanning advances only from a successful main scan', () => {
  const workflow = readFileSync(
    join(
      import.meta.dirname,
      '../../../../.github/workflows/verify-secret-scanning.yml'
    ),
    'utf8'
  );
  const start = workflow.indexOf('  secrets:');
  const scan = workflow.indexOf('verify-secrets.ts', start);
  expect(start).toBeGreaterThan(0);
  expect(workflow).toContain("cron: '*/5 * * * *'");
  expect(workflow).not.toContain('  push:');
  expect(workflow).toContain('branch=main&event=schedule&status=success');
  expect(workflow).toContain(
    "SCAN_BASE: ${{ steps.previous.outputs.sha || 'full' }}"
  );
  expect(workflow).toContain('if: steps.previous.outputs.sha != github.sha');
  expect(workflow.slice(start, scan)).toContain('fetch-depth: 0');
});

test('a missing, malformed, unknown or diverged checkpoint scans the full reachable history', () => {
  const run = (args: readonly string[]) =>
    args[1] === '--is-shallow-repository'
      ? 'false'
      : args[0] === 'rev-parse'
        ? HEAD
        : MAIN_TIP;
  for (const previous of ['', 'not a sha', BASE])
    expect(scheduledSecretsRange(previous, run)).toBe(HEAD);
  expect(scheduledSecretsRange(HEAD, run)).toBeNull();
  expect(() => scheduledSecretsRange(BASE, () => 'true')).toThrow(
    'full history'
  );
});

test('an addition deleted before the next schedule remains in the scanned commits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scheduled-secrets-'));
  const run = (args: readonly string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
      { cwd: dir, encoding: 'utf8' }
    ).trim();
  try {
    run(['init', '-q']);
    run(['commit', '--allow-empty', '-qm', 'baseline']);
    const base = run(['rev-parse', 'HEAD']);
    writeFileSync(join(dir, 'temporary'), 'sentinel');
    run(['add', 'temporary']);
    run(['commit', '-qm', 'added']);
    unlinkSync(join(dir, 'temporary'));
    run(['commit', '-qam', 'removed']);
    const range = scheduledSecretsRange(base, run);
    if (!range) throw new Error('missed intervening commits');
    expect(countScannedCommits(range, run)).toBe(2);
    expect(run(['log', '-p', '--diff-merges=first-parent', range])).toContain(
      '+sentinel'
    );
    expect(run(['diff', range])).toBe('');
  } finally {
    removeTree(dir);
  }
});

test('the first scheduled scans carry forward only successful main checkpoints across renames', () => {
  for (const [previous, current] of [
    ['secret-scanning', 'verify-secret-scanning'],
    ['schema', 'verify-schema-evolution'],
  ]) {
    const workflow = readFileSync(
      join(
        import.meta.dirname,
        '../../../../.github/workflows/' + current + '.yml'
      ),
      'utf8'
    );
    expect(workflow).toContain(
      'actions/workflows/' +
        current +
        '.yml/runs?branch=main&event=schedule&status=success'
    );
    expect(workflow).toContain('if [[ -z "$base" ]]; then');
    expect(workflow).toContain(
      'actions/runs?branch=main&event=schedule&status=success'
    );
    expect(workflow).toContain(
      'select(.path == ".github/workflows/' + previous + '.yml")'
    );
  }
});
