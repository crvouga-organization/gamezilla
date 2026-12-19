import { describe, expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { KNOWN_BUGS_DIR } from '../goal/known-bugs';
import { changedRegressionErrors } from './changed-regressions';
import { governanceInvariantViolations } from './governance-violations';
import {
  findSkipCiDirective,
  isDocsOnly,
  manifestTypecheckErrors,
  parseChangedFiles,
  readChangedFiles,
  readRangeCommits,
  skipCiViolations,
} from './verify-pr-preflight';
import { listItems } from './workflow-yaml';
import { readYamlFixture, valueAt } from './yaml-fixture';

describe('verify-pr-preflight', () => {
  test('parseChangedFiles separates deletions from added, modified, and type-changed files', () => {
    const raw =
      'A\0libs/a/new.ts\0M\0libs/b/mod.ts\0T\0libs/c/link\0D\0libs/d/old.ts\0';
    expect(parseChangedFiles(raw)).toEqual({
      allChanged: [
        'libs/a/new.ts',
        'libs/b/mod.ts',
        'libs/c/link',
        'libs/d/old.ts',
      ],
      amtChanged: ['libs/a/new.ts', 'libs/b/mod.ts', 'libs/c/link'],
    });
  });

  test('parseChangedFiles handles empty diff cleanly', () => {
    expect(parseChangedFiles('')).toEqual({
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
  expect(isDocsOnly(['README.md', 'libs/a/code.ts'])).toBe(false);
  expect(isDocsOnly(['README.md\nSECURITY.md'])).toBe(false);
});

test('preflight checks deleted and rewritten regression tests and new registrations', () => {
  const root = mkdtempSync(join(tmpdir(), 'regression-check-'));
  const registration = join(KNOWN_BUGS_DIR, 'lost-move.json');
  const proof = 'move.test.ts';
  try {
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

const HEAD = 'a'.repeat(40);
const scope = valueAt(
  listItems(
    valueAt(
      readYamlFixture(
        join(
          import.meta.dirname,
          '../../../.github/workflows/factory-scope.yml'
        )
      ),
      'jobs',
      'factory-scope',
      'steps'
    ),
    'scope'
  )[0],
  'with',
  'script'
);
const review = { user: { id: 2 }, state: 'APPROVED', commit_id: HEAD };
const policy = { ...review, user: { id: 3 } };
const pr = {
  head: { sha: HEAD },
  base: { sha: 'base' },
  user: { id: 1 },
  commits: 1,
  changed_files: 1,
  number: 1,
};
const commit = { sha: HEAD, commit: { message: 'change' } };

function runScope(changes: Record<string, unknown>, policyId = '3') {
  if (typeof scope !== 'string') throw new Error('Missing scope check');
  const data = {
    pr,
    current: pr,
    commits: [commit],
    reviews: [review],
    labels: [{ name: 'allow-governance-change' }],
    files: [{ filename: 'libs/profile-client-ts/src/view.tsx' }],
    ...changes,
  };
  const fixture = `
    const data = JSON.parse(process.env.INPUT);
    const context = {repo:{}, eventName:data.pages ? 'merge_group' : 'pull_request_target',
      payload:{pull_request:data.pr,merge_group:{head_sha:data.pr.head.sha,base_sha:'base'}}};
    const core = {info:()=>{},setFailed:msg=>{throw Error(msg)}};
    let reads = 0;
    const github = {
      rest:{
        pulls:{get:async()=>({data: reads++ ? data.current : data.pr}),listCommits:'commits',listFiles:'files',listReviews:'reviews'},
        issues:{listLabelsOnIssue:'labels'},
        repos:{getContent:async()=>({data:{type:'file', encoding:'base64',content:Buffer.from(data.proposed).toString('base64')}}),compareCommitsWithBasehead:async({page})=>({data:data.pages[page-1]})}
      },
      paginate:async key=>data[key]
    };
    await (async()=>{${scope}})();
  `;
  const result = spawnSync(process.execPath, ['-e', fixture], {
    encoding: 'utf8',
    env: {
      INPUT: JSON.stringify(data),
      REVIEWER: '2',
      POLICY_REVIEWER: policyId,
    },
  });
  if (result.error) throw result.error;
  return result.status;
}

test('metadata gate rejects stale, dismissed, self and missing reviews and incomplete PR metadata', () => {
  expect(runScope({})).toBe(0);
  for (const change of [
    { reviews: [] },
    { reviews: [{ ...review, commit_id: 'old' }] },
    { reviews: [review, { ...review, state: 'DISMISSED' }] },
    { reviews: [review, { ...review, state: 'CHANGES_REQUESTED' }] },
    { pr: { ...pr, user: review.user } },
    { pr: { ...pr, changed_files: 2 } },
    { pr: { ...pr, commits: 2 } },
    { current: { ...pr, head: { sha: 'new' } } },
    { commits: [{ ...commit, commit: { message: '[skip ci]' } }] },
  ])
    expect(runScope(change)).toBe(1);
});

test('policy, unknown paths and competitive logic require a distinct policy reviewer', () => {
  for (const filename of [
    'tsconfig.base.json',
    'libs/auth-server-ts/src/session.ts',
    'pkgs/glicko2-shared-ts/src/rating.ts',
    'new/file',
  ]) {
    const files = [{ filename }];
    expect(runScope({ files })).toBe(1);
    expect(runScope({ files, reviews: [review, policy] })).toBe(0);
  }
});

test('queue checks every page of the integration history and rejects partial or stale evidence', () => {
  const first = {
    status: 'ahead',
    total_commits: 2,
    commits: [{ ...commit, sha: 'other' }],
  };
  const second = { ...first, commits: [commit] };
  expect(runScope({ pages: [first, second] })).toBe(0);
  expect(runScope({ pages: [first] })).toBe(1);
  expect(runScope({ pages: [first, first] })).toBe(1);
  expect(
    runScope({
      pages: [
        first,
        {
          ...second,
          commits: [{ ...commit, commit: { message: '[skip ci]' } }],
        },
      ],
    })
  ).toBe(1);
});

test('a label cannot excuse missing or substituted governance checks or secret access', () => {
  const files = [
    {
      filename:
        'libs/infra-shared-ts/tofu/modules/repository/required-checks/verify-end.json',
    },
  ];
  const reviews = [review, policy];
  const proposed = JSON.stringify({
    context: 'verify:end',
    integration_id: 15368,
  });
  expect(runScope({ files, reviews, proposed })).toBe(0);
  for (const id of ['', '2', '1', 'invalid'])
    expect(runScope({ files, reviews, proposed }, id)).toBe(1);
  for (const body of [
    '{',
    null,
    proposed.replace('15368', '42'),
    proposed.replace('verify:end', 'verify:start'),
  ])
    expect(runScope({ files, reviews, proposed: body })).toBe(1);
  const signing = [{ filename: '.github/workflows/mobile.yml' }];
  const mobile = readFileSync(
    join(import.meta.dirname, '../../../.github/workflows/mobile.yml'),
    'utf8'
  );
  expect(runScope({ files: signing, reviews, proposed: mobile })).toBe(0);
  for (const proposed of mobileChanges(mobile))
    expect(runScope({ files: signing, reviews, proposed })).toBe(1);
  const ui = [{ filename: '.github/workflows/ui-quality.yml' }];
  const source = 'on:\n  pull_request: {}';
  expect(runScope({ files: ui, reviews, proposed: source })).toBe(0);
  expect(
    runScope({
      files: ui,
      reviews,
      proposed: source + '\nenv: ${{ secrets.TURBO_TOKEN }}',
    })
  ).toBe(1);
});

test('parsed review workflows reject inherited secrets and guard the two mobile signing jobs', () => {
  const check = (path: string, source: string) =>
    governanceInvariantViolations({
      ['.github/workflows/' + path + '.yml']: source,
    });
  for (const event of [
    'pull_request',
    '[push, pull_request]',
    '{pull_request_target: {}}',
    'pull_request_review',
  ]) {
    const source =
      'on: ' + event + '\njobs:\n  inspect:\n    runs-on: ubuntu-latest\n';
    expect(check('review', source)).toEqual([]);
    for (const clause of [
      'secrets: inherit',
      'env: {TOKEN: "${{ secrets.TOKEN }}"}',
      'env: {TOKEN: "FAST ${{ secrets[\'TOKEN\'] }}"}',
    ])
      expect(check('review', source + '    ' + clause)).toHaveLength(1);
  }
  const mobile = readFileSync(
    join(import.meta.dirname, '../../../.github/workflows/mobile.yml'),
    'utf8'
  );
  expect(check('mobile', mobile)).toEqual([]);
  for (const modified of mobileChanges(mobile))
    expect(check('mobile', modified).length).toBeGreaterThan(0);
});

function mobileChanges(mobile: string): string[] {
  return [
    mobile.replace('mobile-internal', 'unprotected'),
    mobile.replace('mobile-production', 'unprotected'),
    mobile.replace('mobile-android:', 'mobile-android:\n    secrets: inherit'),
    mobile.replace(
      'mobile-ios:',
      'mobile-ios:\n    permissions:\n      id-token: write'
    ),
    mobile.replace('pull_request:', 'pull_request_target:'),
    mobile.replace(
      "github.event_name != 'pull_request'",
      "github.event_name == 'pull_request'"
    ),
    mobile.replace(
      "github.event_name == 'workflow_dispatch' && github.ref",
      "github.event_name == 'pull_request' && github.ref"
    ),
  ];
}

test('the package typecheck command must run the compiler and preserve its exit status', () => {
  const path = 'libs/game-session-shared-ts/package.json';
  const command =
    'tsc --noEmit --incremental --tsBuildInfoFile .cache/tc.tsbuildinfo -p ./tsconfig.tc.json';
  const check = (tc: string) =>
    manifestTypecheckErrors(
      path,
      JSON.stringify({
        scripts: { tc },
        devDependencies: { '@typescript/native': 'catalog:' },
      })
    );
  expect(check(command)).toEqual([]);
  for (const fake of [
    'echo ' + command,
    command + ' || true',
    command + ' --noCheck',
    '',
  ])
    expect(check(fake).length).toBeGreaterThan(0);
});
