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
const checks = Object.fromEntries(
  'correctness requirements security maintainability architecture tests regression performance accessibility integrity complexity scope sideEffects'
    .split(' ')
    .map((key) => [key, 'Fixture evidence for ' + key])
);
const evidence = {
  schema: 1,
  role: 'general',
  base: 'base',
  head: HEAD,
  checks,
  findings: [],
};
const review = {
  body: JSON.stringify(evidence),
  user: { id: 2 },
  state: 'APPROVED',
  commit_id: HEAD,
};
const policy = {
  ...review,
  body: JSON.stringify({
    ...evidence,
    role: 'policy',
    impacts: Object.fromEntries(
      'governance data identity competition interface compatibility recovery blastRadius unknown'
        .split(' ')
        .map((key) => [key, 'Checked impact of ' + key])
    ),
  }),
  user: { id: 3 },
};
const pr = {
  head: { sha: HEAD },
  base: { sha: 'base' },
  user: { id: 1 },
  commits: 1,
  changed_files: 1,
  number: 1,
};
const commit = {
  sha: HEAD,
  author: pr.user,
  committer: pr.user,
  commit: { message: 'change' },
};

function runScope(
  changes: Record<string, unknown>,
  policyId = '3',
  reviewerId = '2'
) {
  if (typeof scope !== 'string') throw new Error('Missing scope check');
  const data = {
    pr,
    current: pr,
    closing: { totalCount: 0, nodes: [] },
    closingHead: HEAD,
    commits: [commit],
    reviews: [review, policy],
    labels: [{ name: 'allow-governance-change' }],
    files: [{ filename: 'libs/profile-client-ts/src/view.tsx' }],
    ...changes,
  };
  const fixture = `
    const data = JSON.parse(process.env.INPUT);
    const context = {repo:{}, eventName:data.pages ? 'merge_group' : 'pull_request_target',
      payload:{pull_request:data.pr,merge_group:{head_sha:data.pr.head.sha,base_sha:'base'}}};
    const core = {info:()=>{},warning:()=>{},setFailed:msg=>{throw Error(msg)}};
    let reads = 0;
    const github = {
      graphql: async()=>({repository:{pullRequest:{headRefOid:data.closingHead,closingIssuesReferences:data.closing}}}),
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
      REVIEWER: reviewerId,
      POLICY_REVIEWER: policyId,
    },
  });
  if (result.error) throw result.error;
  return result.status;
}

test('metadata checks execute the proposed CI contract and enforce the path cap', () => {
  const filename = 'mise-tasks/ci-contracts';
  const files = [{ filename }];
  const proposed = readFileSync(
    join(import.meta.dirname, '../../..', filename),
    'utf8'
  );
  expect(runScope({ files, proposed })).toBe(0);
  expect(
    runScope({
      files,
      proposed: proposed.replace(
        './workflow-remote.test.ts',
        './other.test.ts'
      ),
    })
  ).toBe(1);
  for (const count of [40, 41]) {
    const files = Array.from({ length: count }, (_, i) => ({
      filename: 'libs/tools-harness-ts/scripts/new-' + String(i) + '.ts',
    }));
    const current = { ...pr, changed_files: count };
    expect(
      runScope({ files, current, pr: current, proposed: 'export {};' })
    ).toBe(count === 40 ? 0 : 1);
  }
});

test('metadata gate rejects stale, dismissed, self and missing reviews and incomplete PR metadata', () => {
  expect(runScope({})).toBe(0);
  for (const change of [
    { reviews: [] },
    { commits: [{ ...commit, author: null }] },
    { commits: [{ ...commit, committer: null }] },
    { commits: [{ ...commit, author: policy.user }] },
    { commits: [{ ...commit, committer: review.user }] },
    { reviews: [review, { ...policy, body: review.body }] },
    { reviews: [{ ...review, commit_id: 'old' }, policy] },
    { reviews: [review, { ...review, state: 'DISMISSED' }, policy] },
    { reviews: [review, { ...review, state: 'CHANGES_REQUESTED' }, policy] },
    { pr: { ...pr, user: review.user } },
    { pr: { ...pr, changed_files: 2 } },
    { pr: { ...pr, commits: 2 } },
    { current: { ...pr, head: { sha: 'new' } } },
    { commits: [{ ...commit, commit: { message: '[skip ci]' } }] },
  ])
    expect(runScope(change)).toBe(1);
});

test('without configured reviewers no approval is needed and other checks still apply', () => {
  const alone = (change: object) =>
    runScope({ reviews: [], ...change }, '', '');
  expect(alone({})).toBe(0);
  expect([runScope({}, '3', ''), runScope({}, '', '2')]).toEqual([1, 1]);
  for (const change of [
    { files: [{ filename: 'turbo.json', status: 'removed' }] },
    { commits: [{ ...commit, commit: { message: '[skip ci]' } }] },
    { pr: { ...pr, changed_files: 2 } },
  ])
    expect(alone(change)).toBe(1);
});

test('policy, unknown paths and competitive logic require a distinct policy reviewer', () => {
  for (const filename of [
    'tsconfig.base.json',
    'libs/profile-client-ts/src/view.tsx',
    'libs/auth-server-ts/src/session.ts',
    'pkgs/glicko2-shared-ts/src/rating.ts',
    'new/file',
  ]) {
    const files = [{ filename }];
    const proposed =
      filename === 'tsconfig.base.json'
        ? readFileSync(join(import.meta.dirname, '../../..', filename), 'utf8')
        : '';
    expect(runScope({ files, proposed, reviews: [review] })).toBe(1);
    expect(runScope({ files, proposed, reviews: [review, policy] })).toBe(0);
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
  const proposed = JSON.stringify({
    context: 'verify:end',
    integration_id: 15368,
  });
  expect(runScope({ files, proposed })).toBe(0);
  for (const id of ['', '2', '1', 'invalid'])
    expect(runScope({ files, proposed }, id)).toBe(1);
  for (const body of [
    '{',
    null,
    proposed.replace('15368', '42'),
    proposed.replace('verify:end', 'verify:start'),
  ])
    expect(runScope({ files, proposed: body })).toBe(1);
});

function reviewedWorkflow(name: string) {
  const filename = '.github/workflows/' + name + '.yml';
  const source = readFileSync(
    join(import.meta.dirname, '../../..', filename),
    'utf8'
  );
  const run = (proposed: string) =>
    runScope({ files: [{ filename }], proposed });
  expect(run(source)).toBe(0);
  return { source, run };
}

test('both review checks protect mobile signing jobs', () => {
  const { source, run } = reviewedWorkflow('mobile');
  const check = (body: string) =>
    governanceInvariantViolations({ '.github/workflows/mobile.yml': body });
  expect(check(source)).toEqual([]);
  for (const modified of mobileChanges(source)) {
    expect(run(modified)).toBe(1);
    expect(check(modified).length).toBeGreaterThan(0);
  }
});

test('the base policy rejects unreviewed scope, fanout, verdict and UI changes', () => {
  const pr = reviewedWorkflow('verify-pr');
  for (const token of [
    '*) docs=false ;;',
    'strategy.job-total',
    'ci-budget-shell {0}',
    'run: *gate',
  ])
    expect(pr.run(pr.source.replace(token, 'ignored')), token).toBe(1);
  const queue = reviewedWorkflow('verify-merge-queue');
  expect(
    queue.run(queue.source.replace('profile: release', 'profile: fast'))
  ).toBe(1);
  const { source, run } = reviewedWorkflow('ui-quality');
  for (const token of [
    'merge_group:',
    'id: demand',
    'ui-quality:report',
    'git rev-parse HEAD',
    '== all &&',
    '$GITHUB_RUN_ATTEMPT-$i',
  ])
    expect(run(source.replaceAll(token, 'removed')), token).toBe(1);
  expect(run(source + '\nenv: ${{ secrets.TURBO_TOKEN }}')).toBe(1);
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
      "(github.event_name == 'push' || github.event_name == 'workflow_dispatch')",
      "github.event_name != 'pull_request'"
    ),
    mobile.replace(
      "github.event_name == 'workflow_dispatch' && github.ref",
      "github.event_name == 'pull_request' && github.ref"
    ),
  ];
}

test('structured reviews cover the exact diff and close each classified finding', () => {
  const finding = {
    id: 'r1',
    severity: 'high',
    action: 'Add regression coverage',
    resolution: 'Replayed the failing scenario',
    status: 'resolved',
  };
  const check = (change: Record<string, unknown>) =>
    runScope({
      reviews: [
        { ...review, body: JSON.stringify({ ...evidence, ...change }) },
        policy,
      ],
    });
  expect(check({ findings: [finding] })).toBe(0);
  for (const invalid of [
    { base: 'stale' },
    { head: 'previous' },
    { checks: { ...checks, security: '' } },
    { findings: [finding, finding] },
    { findings: [{ ...finding, status: 'open' }] },
    { findings: [{ ...finding, severity: 'unknown' }] },
    { findings: [{ ...finding, resolution: '' }] },
  ])
    expect(check(invalid)).toBe(1);
});

test('a rename retains the policy requirements of its prior domain', () => {
  const files = [
    {
      filename: 'README.md',
      previous_filename: 'libs/auth-shared-ts/src/login.ts',
    },
  ];
  const renamed = {
    ...evidence,
    role: 'policy',
    impacts: {
      blastRadius: 'Reviewed rename scope',
      compatibility: 'Reviewed caller compatibility',
    },
  };
  const approve = (body: unknown) =>
    runScope({
      files,
      reviews: [review, { ...policy, body: JSON.stringify(body) }],
    });
  expect(approve(renamed)).toBe(1);
  expect(
    approve({
      ...renamed,
      impacts: { ...renamed.impacts, identity: 'Verified login behavior' },
    })
  ).toBe(0);
});

test('SLO recovery belongs to Health even when reviews are optional', () => {
  const closing = (name: string) => ({totalCount: 1,nodes:[{labels:{totalCount:1,nodes:[{name}]}}]});
  expect(runScope({closing:closing('bug')})).toBe(0);
  expect(runScope({closing:closing('slo-failure')}, '', '')).toBe(1);
  expect(runScope({closing:closing('SLO-Failure')})).toBe(1);
  expect(runScope({closingHead:'stale'})).toBe(1);
  expect(runScope({closing:{totalCount:1,nodes:[]}})).toBe(1);
  expect(runScope({closing:{totalCount:1,nodes:[{labels:{totalCount:1,nodes:[]}}]}})).toBe(1);
});
