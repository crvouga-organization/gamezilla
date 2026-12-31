import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { countScannedCommits, secretsScanRange } from './secrets-scan-range';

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

test('a queue revision scans the complete group and never falls back to its tip', () => {
  const head = 'a'.repeat(40);
  const env = {
    GITHUB_EVENT_NAME: 'merge_group',
    GITHUB_SHA: head,
    PR_HEAD: head,
    PR_BASE: BASE,
  };
  const { run, calls } = git(BASE);
  expect(secretsScanRange(env, run)).toBe(`${BASE}..${head}`);
  expect(calls).toEqual([`merge-base ${BASE} ${head}`]);
  for (const override of [
    { PR_HEAD: '' },
    { PR_BASE: '' },
    { PR_BASE: head },
    { GITHUB_SHA: BASE },
    { PR_HEAD: 'HEAD', GITHUB_SHA: 'HEAD' },
  ])
    expect(() => secretsScanRange({ ...env, ...override }, run)).toThrow();
  for (const base of [undefined, MAIN_TIP, head])
    expect(() => secretsScanRange(env, git(base).run)).toThrow();
});

// regression: a-release-scanned-no-commit-for-secrets
test('a range without a commit to scan is refused instead of passing', () => {
  expect(countScannedCommits('base..head', () => '3')).toBe(3);
  for (const answer of [undefined, '0', 'fatal: ambiguous argument'])
    expect(() => countScannedCommits('head~1..head', () => answer)).toThrow(
      'holds no commit to scan'
    );
});

test('the release fetches the commit before the one it scans', () => {
  const workflow = readFileSync(
    join(import.meta.dirname, '../../../../.github/workflows/deploy.yml'),
    'utf8'
  );
  const start = workflow.indexOf('  release-integrity:');
  const scan = workflow.indexOf('verify-secrets.ts', start);
  expect(start).toBeGreaterThan(0);
  expect(workflow.slice(start, scan)).toContain('--depth=2 origin');
});
