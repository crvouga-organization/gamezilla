import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { governanceInvariantViolations } from '@platform/workspace-cli-harness/governance-violations';
import { isolateGitFixtures } from '@platform/workspace-cli-harness/test-git';
import { KNOWN_BUGS_DIR } from '../goal/known-bugs';
import { changedRegressionErrors } from './changed-regressions';
import {
  findSkipCiDirective,
  isDocsOnly,
  parseChangedFiles,
  readChangedFiles,
  readRangeCommits,
  skipCiViolations,
} from './verify-pr-preflight';
import { writeWorkspaceRoot } from './workspace-root-fixture';

isolateGitFixtures();

describe('verify-pr-preflight', () => {
  test('parseChangedFiles separates deletions from added, modified, and type-changed files', () => {
    const raw =
      'A\0product/play/a/new.ts\0M\0product/play/b/mod.ts\0T\0product/play/c/link\0D\0product/play/d/old.ts\0';
    expect(parseChangedFiles(raw)).toEqual({
      renames: new Map(),
      allChanged: [
        'product/play/a/new.ts',
        'product/play/b/mod.ts',
        'product/play/c/link',
        'product/play/d/old.ts',
      ],
      amtChanged: [
        'product/play/a/new.ts',
        'product/play/b/mod.ts',
        'product/play/c/link',
      ],
    });
  });

  test('parseChangedFiles handles empty diff cleanly', () => {
    expect(parseChangedFiles('')).toEqual({
      renames: new Map(),
      allChanged: [],
      amtChanged: [],
    });
  });
});

describe('verify-pr-preflight skip-ci checks', () => {
  test('findSkipCiDirective detects bracketed skip directives and skip-checks trailers', () => {
    for (const token of [
      'skip ci',
      'ci skip',
      'no ci',
      'skip actions',
      'actions skip',
      'SKIP CI',
    ]) {
      const tag = `[${token}]`;
      expect(findSkipCiDirective(`chore: bump ${tag}`)).toBe(tag);
    }
    expect(findSkipCiDirective('body\nskip-checks: true\nmore')).toBe(
      'skip-checks: true'
    );
    expect(
      findSkipCiDirective('normal commit message without directives')
    ).toBe(null);
  });

  test('skipCiViolations rejects skip directives in PR title, body, and commit messages', () => {
    const errors = skipCiViolations({
      title: `feat: update [${'skip ci'}]`,
      body: 'Summary\n  skip-checks: true',
      commits: [
        { sha: 'abcdef123456', message: 'clean commit' },
        { sha: '123456abcdef', message: `fix: typo\n\n[${'no ci'}]` },
      ],
    });
    expect(errors).toEqual([
      `verify-pr-preflight: PR title contains CI-skip directive "[${'skip ci'}]"`,
      'verify-pr-preflight: PR body contains CI-skip directive "skip-checks: true"',
      `verify-pr-preflight: commit 123456a contains CI-skip directive "[${'no ci'}]"`,
    ]);
    expect(
      skipCiViolations({
        title: 'Clean PR title',
        body: 'Clean body',
        commits: [{ sha: 'abcdef123456', message: 'clean commit' }],
      })
    ).toEqual([]);
  });
});

describe('readRangeCommits', () => {
  test('reads commit hashes and full messages across base..head', () => {
    const dir = mkdtempSync(join(tmpdir(), 'preflight-commits-'));
    const git = (...args: readonly string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
        { cwd: dir, encoding: 'utf8' }
      ).trim();
    try {
      git('init', '--quiet');
      writeFileSync(join(dir, 'a.txt'), '1');
      git('add', '.');
      git('commit', '--quiet', '-m', 'base');
      const base = git('rev-parse', 'HEAD');
      writeFileSync(join(dir, 'a.txt'), '2');
      git('add', '.');
      git(
        'commit',
        '--quiet',
        '-m',
        `feat [${'ci skip'}]`,
        '-m',
        'body line\u001fhidden\u001e [skip actions]'
      );
      const head = git('rev-parse', 'HEAD');
      const commits = readRangeCommits(base, head, dir);
      expect(commits).toHaveLength(1);
      expect(commits[0]?.sha).toBe(head);
      expect(commits[0]?.message).toContain(`[${'ci skip'}]`);
      expect(commits[0]?.message).toContain('[skip actions]');
      expect(readRangeCommits(undefined, undefined, dir)).toEqual([]);
    } finally {
      removeTree(dir, { whenLocked: 'leave' });
    }
  });
});

test('the documentation shortcut requires a nonempty, exclusively root documentation diff', () => {
  expect(isDocsOnly(['README.md', 'SECURITY.md'])).toBe(true);
  expect(isDocsOnly([])).toBe(false);
  expect(isDocsOnly(['README.md', 'product/play/a/code.ts'])).toBe(false);
  expect(isDocsOnly(['README.md\nSECURITY.md'])).toBe(false);
});

test('preflight checks deleted and rewritten regression tests and new registrations', () => {
  const root = mkdtempSync(join(tmpdir(), 'regression-check-'));
  const registration = join(KNOWN_BUGS_DIR, 'lost-move.json');
  const proof = 'move.test.ts';
  try {
    writeWorkspaceRoot(root);
    mkdirSync(join(root, KNOWN_BUGS_DIR), { recursive: true });
    writeFileSync(
      join(root, registration),
      JSON.stringify({ summary: 'Lost move', regressionTest: proof })
    );
    expect(changedRegressionErrors(root, ['other.test.ts'])).toEqual([]);
    expect(changedRegressionErrors(root, [proof]).join()).toContain(
      'test not found'
    );
    writeFileSync(join(root, proof), 'test("other", () => {});');
    expect(changedRegressionErrors(root, [registration]).join()).toContain(
      'does not contain marker'
    );
    expect(changedRegressionErrors(root, [proof]).join()).toContain(
      'does not contain marker'
    );
    writeFileSync(
      join(root, proof),
      '// regression: lost-move\ntest("move", () => {});'
    );
    expect(changedRegressionErrors(root, [proof])).toEqual([]);
  } finally {
    removeTree(root, { whenLocked: 'leave' });
  }
});

test('a git failure cannot turn local preflight into an empty diff', () => {
  const dir = mkdtempSync(join(tmpdir(), 'preflight-not-git-'));
  try {
    expect(() => readChangedFiles(undefined, undefined, dir)).toThrow(
      'git diff failed'
    );
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});

function mobileChanges(mobile: string): string[] {
  return [
    mobile.replace(
      'env: *app-store-connect',
      'env: { KEY: ${{ secrets.OTHER }} }'
    ),
    mobile.replace('needs: mobile-testflight', 'needs: mobile-android'),
    mobile.replace('upload-ios.mjs verify', 'upload-ios.mjs'),
    mobile.replace(
      'testflight-availability:',
      'testflight-availability:\n    if: always()'
    ),
    mobile.replace('mobile-internal', 'unprotected'),
    mobile.replace('mobile-production', 'unprotected'),
    mobile.replace('mobile-android:', 'mobile-android:\n    secrets: inherit'),
    mobile.replace('id-token: write', 'id-token: read'),
    mobile.replace('  push:', '  pull_request_target:\n  push:'),
    mobile.replace(
      "github.ref == 'refs/heads/main'",
      "github.event_name != 'pull_request'"
    ),
    mobile.replace(
      "github.event_name == 'workflow_dispatch' && github.ref",
      "github.event_name == 'pull_request' && github.ref"
    ),
  ];
}

test('the governance check protects mobile signing jobs', () => {
  const path = '.github/workflows/deploy-mobile.yml';
  const source = readFileSync(
    join(import.meta.dirname, '../../../..', path),
    'utf8'
  );
  const check = (text: string) =>
    governanceInvariantViolations({ [path]: text });
  expect(check(source)).toEqual([]);
  for (const modified of mobileChanges(source))
    expect(check(modified).length).toBeGreaterThan(0);
});

test('core workflows cannot be deleted', () => {
  for (const path of [
    '.github/workflows/deploy-web.yml',
    '.github/workflows/ops-failure-reconciliation.yml',
    'turbo.json',
  ])
    expect(
      governanceInvariantViolations({ [path]: null }).length,
      path
    ).toBeGreaterThan(0);
});
