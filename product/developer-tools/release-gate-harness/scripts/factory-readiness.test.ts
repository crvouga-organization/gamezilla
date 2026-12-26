// @io-wall-ok clock

import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { PR_TASKS } from '@platform/workspace-cli-harness/ci-stage';
import {
  FACTORY_SCOPE_LITERALS,
  GOVERNANCE_FILE_CAP,
  NIGHTLY_CEILING_SECONDS,
  PR_DEADLINE_SECONDS,
} from '@platform/workspace-cli-harness/factory-limits';
import { repositoryReadinessViolations } from '@platform/workspace-cli-harness/factory-readiness';
import {
  governanceInvariantViolations,
  RELEASE_CEILING_SECONDS,
} from '@platform/workspace-cli-harness/governance-violations';
import { MAIN_VERIFY_TASKS } from '@platform/workspace-cli-harness/turbo-ci-catalog';
import {
  hasRemoteCreds,
  resolveCacheFlag,
  turboChildEnv,
} from '@platform/workspace-cli-harness/turbo-ci-run';
import {
  catalogStageViolations,
  verificationStage,
} from '@platform/workspace-cli-harness/verification-stage';
import { NIGHTLY_SUITES } from '@platform/workspace-cli-harness/verify-profile';
import { runBodies } from '@platform/workspace-cli-harness/workflow-run-bodies';
import {
  fieldOf,
  listItems,
} from '@platform/workspace-cli-harness/workflow-yaml';
import {
  readYamlFixture,
  valueAt,
} from '@platform/workspace-cli-harness/yaml-fixture';
import { criticalCoverageFailures } from './coverage-thresholds';
import { mutationEvidenceFailures } from './verify-coverage';

const ROOT = join(import.meta.dirname, '../../../..');

test('every catalog and nightly task has a pr, release, or nightly stage', () => {
  const nightly = Object.values(NIGHTLY_SUITES).flatMap((suite) => [
    ...suite.tasks,
  ]);
  const costs = { '@apps/stack#test': 132, lint: 50 };
  const options = { prTasks: PR_TASKS, costs };
  expect(
    catalogStageViolations({
      tasks: [...MAIN_VERIFY_TASKS, ...nightly],
      prTasks: PR_TASKS,
      costs,
    })
  ).toEqual([]);
  expect(verificationStage('lint', { prTasks: PR_TASKS, costs })).toBe('pr');
  expect(
    verificationStage('@apps/stack#test', { prTasks: PR_TASKS, costs })
  ).toBe('nightly');
  expect(
    verificationStage('@apps/stack#test', {
      prTasks: PR_TASKS,
      costs: { '@apps/stack#test': 60 },
    })
  ).toBe('pr');
  expect(
    verificationStage('@platform/workspace-cli-harness#verify:secrets', options)
  ).toBe('release');
  expect(
    verificationStage(
      '@product/app-shell-server#verify:schema-evolution',
      options
    )
  ).toBe('release');
  expect(verificationStage('@apps/stack#test:spec:0', options)).toBe('nightly');
  expect(PR_DEADLINE_SECONDS).toBe(300);
  expect(RELEASE_CEILING_SECONDS).toBe(300);
  expect(NIGHTLY_CEILING_SECONDS).toBe(3600);
  expect(GOVERNANCE_FILE_CAP).toBe(40);
});

test('verify:end exit 0 fails even when the command remains in a comment', () => {
  const violations = governanceInvariantViolations({
    '.github/workflows/verify-pr.yml':
      'on:\n  pull_request:\njobs:\n  verify:\n    steps:\n      - run: exit 0\n# turbo-ci-run.ts verify:ci\n',
  });
  expect(violations.join('\n')).toContain('turbo-ci-run.ts verify:ci');
});

test('a verify workflow that keeps the command and the deadline passes', () => {
  const text = readFileSync(
    join(ROOT, '.github/workflows/verify-pr.yml'),
    'utf8'
  );
  expect(
    runBodies(text).some((body) => body.includes('turbo-ci-run.ts verify:ci'))
  ).toBe(true);
  expect(
    governanceInvariantViolations({ '.github/workflows/verify-pr.yml': text })
  ).toEqual([]);
});

test('the repository on disk satisfies the readiness invariants', () => {
  expect(repositoryReadinessViolations(ROOT)).toEqual([]);
});

test('the factory-scope script carries the invariant literals and no bot exemption', () => {
  const text = readFileSync(
    join(ROOT, '.github/workflows/factory-scope.yml'),
    'utf8'
  );
  for (const literal of FACTORY_SCOPE_LITERALS) expect(text).toContain(literal);
  expect(text).not.toContain('isBotAuthor');
  expect(text).not.toContain('[bot]');
});

const HEAD = 'a'.repeat(40);

function steps(file: string, job: string) {
  const workflow = readYamlFixture(
    join(import.meta.dirname, '../../../../.github/workflows', file + '.yml')
  );
  return listItems(valueAt(workflow, 'jobs', job, 'steps'), job);
}

function command(file: string, job: string, token: string) {
  const commands = steps(file, job).map((step) => fieldOf(step, 'run'));
  const body = commands.find(
    (run) => typeof run === 'string' && run.includes(token)
  );
  if (typeof body !== 'string')
    throw new Error('Missing workflow check ' + token);
  return body;
}

function shell(body: string, env: Record<string, string>) {
  const result = spawnSync('bash', ['--noprofile', '--norc', '-c', body], {
    encoding: 'utf8',
    env: { PATH: process.env['PATH'], HOME: process.env['HOME'], ...env },
  });
  if (result.error) throw result.error;
  return result.status;
}

test('UI proof checks flat single downloads and per-artifact multi-shard downloads', () => {
  const proof = command('ui-quality', 'ui-quality-report', 'SCENARIOS');
  const root = mkdtempSync(join(tmpdir(), 'ui-shard-download-'));
  try {
    const dir = join(
      root,
      'product/developer-tools/ui-quality-harness/.cache/uiclip/shards-in'
    );
    mkdirSync(dir, { recursive: true });
    const fixture = `set -eu
      GIT_DIR=$(git rev-parse --absolute-git-dir)
      export GIT_DIR
      GITHUB_SHA=$(git rev-parse HEAD)
      cd "$ROOT"`;
    const verify = (expected: number[]) =>
      shell(fixture + '\n' + proof, {
        ROOT: root,
        UICLIP_SCOPE: 'all',
        UICLIP_PATTERN: '',
        GITHUB_RUN_ID: '123',
        GITHUB_RUN_ATTEMPT: '2',
        EXPECTED: JSON.stringify(expected),
        SCENARIOS: '650',
      });
    const file = join(dir, 'shard-1.json');
    writeFileSync(file, '');
    expect(verify([1])).toBe(1);
    writeFileSync(file, '{}');
    expect(verify([1])).toBe(0);
    const download = (attempt: number, shard: number) => {
      const folder = join(dir, `ui-quality-shard-123-${attempt}-${shard}`);
      mkdirSync(folder);
      writeFileSync(join(folder, `shard-${shard}.json`), '{}');
    };
    download(1, 1);
    download(2, 2);
    expect(verify([1, 2])).toBe(1);
    download(2, 1);
    expect(verify([1, 2])).toBe(0);
  } finally {
    removeTree(root);
  }
});

function verdict(name: string, patch: Record<string, unknown> = {}) {
  return {
    app: { id: 40 },
    head_sha: HEAD,
    name: 'factory/' + name,
    status: 'completed',
    conclusion: 'success',
    completed_at: new Date().toISOString().split('.')[0] + 'Z',
    ...patch,
  };
}

function admit(stage: string, response: string, attestor = '40') {
  const check = command('deploy', 'release-build', 'check-runs?');
  const fixture = `timeout() {
    [[ "$1 $2 $3 $4" == "15 gh api repos/o/r/commits/$GITHUB_SHA/check-runs?check_name=factory%2F${stage}&filter=latest" ]] || return 1
    printf '%s' "$RESPONSE"
  }`;
  return shell(fixture + '\n' + check, {
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_SHA: HEAD,
    ATTESTOR: attestor,
    RESPONSE: response,
  });
}

test.each(['production'])(
  'only an unambiguous fresh independent %s verdict authorizes this SHA',
  (stage) => {
    const payload = (runs: unknown[]) =>
      JSON.stringify({ total_count: runs.length, check_runs: runs });
    const valid = verdict(stage);
    const yes = payload([valid]);
    expect(admit(stage, yes)).toBe(0);
    expect(admit(stage, yes, '')).toBe(stage === 'production' ? 0 : 1);
    for (const app of ['15368', '41', '40.0'])
      expect(admit(stage, yes, app)).toBe(1);
    for (const raw of [
      '',
      '{',
      '{}',
      yes + '\n' + yes,
      payload([]),
      payload([valid, valid]),
    ])
      expect(admit(stage, raw)).toBe(1);
    for (const patch of [
      { head_sha: 'old' },
      { name: 'other' },
      { app: null },
      { status: 'queued' },
      { completed_at: '2001-01-01T00:00:00Z' },
      { completed_at: '2100-01-01T00:00:00Z' },
      ...['skipped', 'cancelled', 'neutral', 'timed_out', 'failure', null].map(
        (conclusion) => ({ conclusion })
      ),
    ])
      expect(admit(stage, payload([verdict(stage, patch)]))).toBe(1);
  }
);

const RECOVERY = ['release-recover', 'deploy-rollback'];

test('all automatic writers run the same admission check before checkout, with recovery independent', () => {
  const gate = command('deploy', 'release-build', 'check-runs?');
  for (const [file, jobs] of [
    [
      'deploy',
      [
        'release-build',
        'release-data',
        'release-integrity',
        'release-promote',
        'release-promote-migration',
        'release-indexes',
        'release-companion-audio',
      ],
    ],
    [
      'infra',
      [
        'infra-repository-policy',
        'infra-production',
        'infra-fleet',
        'infra-restore-drill',
        'retire-ci-bucket',
      ],
    ],
  ] as const) {
    const workflow = readYamlFixture(
      join(ROOT, '.github/workflows', `${file}.yml`)
    );
    const exceptions = file === 'deploy' ? RECOVERY : ['infra-drift'];
    expect(Object.keys(workflow['jobs'] ?? {}).sort()).toEqual(
      [...jobs, ...exceptions].sort()
    );
    for (const job of jobs) {
      expect(valueAt(workflow, 'jobs', job, 'permissions', 'checks')).toBe(
        'read'
      );
      expect(
        valueAt(workflow, 'jobs', job, 'continue-on-error')
      ).toBeUndefined();
      const list = steps(file, job);
      const at = list.findIndex((step) => fieldOf(step, 'run') === gate);
      expect(at, job).toBeGreaterThanOrEqual(0);
      expect(fieldOf(list[at], 'if')).toBeUndefined();
      expect(fieldOf(list[at], 'continue-on-error')).toBeUndefined();
      expect(valueAt(list[at], 'env', 'ATTESTOR')).toBe(
        '${{ vars.FACTORY_ATTESTOR_APP_ID }}'
      );
      expect(
        list.findIndex((step) => fieldOf(step, 'uses') !== undefined),
        job
      ).toBeGreaterThan(at);
    }
  }
  for (const job of ['release-recover', 'deploy-rollback'])
    expect(
      steps('deploy', job).some((step) => fieldOf(step, 'run') === gate)
    ).toBe(false);
});

test('unverified migration mode blocks publication before any data write', () => {
  const gate = command('deploy', 'release-build', 'Only immutable');
  expect(shell(gate, { MODE: 'version' })).toBe(0);
  for (const mode of ['migration', '', 'unknown'])
    expect(shell(gate, { MODE: mode })).toBe(1);
  const workflow = readYamlFixture(
    join(import.meta.dirname, '../../../../.github/workflows/deploy.yml')
  );
  expect(valueAt(workflow, 'jobs', 'release-integrity', 'needs')).toEqual([
    'release-build',
  ]);
  expect(valueAt(workflow, 'jobs', 'release-data', 'needs')).toEqual([
    'release-integrity',
  ]);
});

test('an infrastructure approval cannot authorize a stale apply or an unreadable main ref', () => {
  const gate = command('infra', 'infra-fleet', 'commits/main');
  for (const sha of [HEAD, 'old', '']) {
    const body = 'timeout() { echo "$CURRENT"; }\n' + gate;
    expect(
      shell(body, { GITHUB_SHA: HEAD, GITHUB_REPOSITORY: 'o/r', CURRENT: sha })
    ).toBe(sha === HEAD ? 0 : 1);
  }
  for (const id of [
    'infra-fleet',
    'infra-repository-policy',
    'infra-production',
  ]) {
    const list = steps('infra', id);
    for (const [index, step] of list.entries()) {
      if (String(fieldOf(step, 'run')).includes('#apply:'))
        expect(fieldOf(list[index - 1], 'run')).toBe(gate);
    }
  }
});

test('pull request verification isolates the shared cache even with inherited credentials', () => {
  const env = turboChildEnv({
    GITHUB_EVENT_NAME: 'pull_request',
    TURBO_TOKEN: 'fixture',
    TURBO_CACHE: 'local:rw,remote:rw',
  });
  expect(env['TURBO_TOKEN']).toBeUndefined();
  expect(resolveCacheFlag(env, hasRemoteCreds(env))).toBe('local:rw');
});

test('feedback uses its own credential and data publication requires a verdict', () => {
  const workflow = readYamlFixture(join(ROOT, '.github/workflows/deploy.yml'));
  const build = steps('deploy', 'release-build').find(
    (step) => fieldOf(step, 'id') === 'build'
  );
  expect(valueAt(build, 'env', 'FEEDBACK_GITHUB_TOKEN')).toBe(
    '${{ secrets.FEEDBACK_GITHUB_TOKEN }}'
  );
  expect(JSON.stringify(workflow)).not.toContain('GITHUB_ADMIN_TOKEN');
  for (const id of Object.keys(workflow['jobs'] ?? {})) {
    expect(
      JSON.stringify(valueAt(workflow, 'jobs', id, 'env') ?? {}),
      id
    ).not.toContain('secrets.');
    for (const step of steps('deploy', id)) {
      if (/\$\{\{[^}]*\bsecrets\b/.test(JSON.stringify(step)))
        expect(fieldOf(step, 'run'), id).toMatch(
          /deploy:local |companion:generate |scripts\/(promote|recover|rollback)\.ts/
        );
    }
  }
  const gate = command('deploy', 'release-data', 'DATA_RESULT');
  for (const status of ['applied', 'superseded', '', 'failed', 'incomplete'])
    expect(shell(gate, { DATA_RESULT: status })).toBe(
      ['applied', 'superseded'].includes(status) ? 0 : 1
    );
});

test('hardening ledger covers every requirement with local evidence and explicit limits', () => {
  const ledger: unknown = JSON.parse(
    readFileSync(join(import.meta.dirname, '../factory-hardening.json'), 'utf8')
  );
  const rows = listItems(fieldOf(ledger, 'requirements'), 'requirements');
  expect(rows.map((row) => fieldOf(row, 'id'))).toEqual(
    Array.from({ length: 39 }, (_, i) => i + 1)
  );
  for (const row of rows) {
    for (const field of [
      'requirement',
      'implementation',
      'gap',
      'remediation',
      'enforcement',
      'limitations',
    ]) {
      const entry = fieldOf(row, field);
      expect(typeof entry === 'string' && entry.trim().length > 0, field).toBe(
        true
      );
    }
    expect(['medium', 'high', 'critical', 'low']).toContain(
      String(fieldOf(row, 'severity'))
    );
    expect(['blocked', 'partial', 'verified']).toContain(
      String(fieldOf(row, 'status'))
    );
    const path = fieldOf(row, 'evidence');
    if (
      typeof path !== 'string' ||
      !/^(?:[.]github|apps|libs|pkgs|product|platform)\//.test(path) ||
      path.includes('..')
    )
      throw new Error('Missing local evidence path');
    expect(existsSync(join(ROOT, path)), path).toBe(true);
  }
  if (rows.some((row) => fieldOf(row, 'status') !== 'verified'))
    expect(fieldOf(ledger, 'productionReady')).toBe(false);
});

test('policy installation rejects missing identities and an invalid release record prevents publication', () => {
  const reviewer = command(
    'infra',
    'infra-repository-policy',
    'FACTORY_POLICY_REVIEWER_ID'
  );
  expect(shell(reviewer, { REVIEWER: '', POLICY_REVIEWER: '' })).toBe(0);
  expect(shell(reviewer, { REVIEWER: '', POLICY_REVIEWER: '2' })).toBe(1);
  for (const id of ['', '1', '2', 'other'])
    expect(shell(reviewer, { REVIEWER: '1', POLICY_REVIEWER: id })).toBe(
      id === '2' ? 0 : 1
    );
  const admission = command('deploy', 'release-integrity', 'RECORD_SHA256');
  for (const digest of ['', HEAD, 'z'.repeat(64), 'a'.repeat(64)])
    expect(
      shell(admission, {
        RECORD_SHA256: digest,
        RELEASE_DEADLINE: '4102444800',
        RELEASE_MINIMUM_BEFORE_PRODUCTION: '10',
      })
    ).toBe(digest === 'a'.repeat(64) ? 0 : 1);
});

test('critical package floors reject missing results, duplicate evidence and regressions hidden by totals', () => {
  const name = '@platform/glicko2-shared';
  const exact = {
    tier: 'pkgs',
    branchesHit: 0,
    branchesFound: 0,
    name,
    linesHit: 124,
    linesFound: 125,
    functionsHit: 11,
    functionsFound: 11,
    filesReached: 1,
    filesTotal: 1,
  };
  const errors = (...results: (typeof exact)[]) =>
    criticalCoverageFailures(results).filter((message) =>
      message.startsWith(name)
    );
  expect(errors(exact)).toEqual([]);
  expect(errors()).toHaveLength(1);
  expect(errors(exact, exact)).toHaveLength(1);
  for (const change of [
    { linesHit: 123 },
    { linesHit: 8_935_141_660_702_575, linesFound: 9_007_199_254_740_499 },
    { functionsHit: 10 },
    { filesTotal: 2 },
    { linesFound: 0 },
    { functionsFound: Number.NaN },
  ]) {
    expect(errors({ ...exact, ...change })).toHaveLength(1);
  }
});

test('the critical campaign rejects removed, duplicate and skipped mutation results', () => {
  const cases = [
    '<testcase file="product/games/chess/chess-match-shared/tests/mutation.test.ts" name="chess setup, replay and adjudication reject every scripted mutation"/>',
    '<testcase file="product/games/quoridor/quoridor-shared/tests/mutation.test.ts" name="Quoridor walls, jumps and replay detect every scripted mutation"/>',
    '<testcase file="product/games/quoridor/quoridor-shared/tests/mutation.test.ts" name="wall placement alone cannot certify pawn jumps"/>',
    '<testcase file="product/games/battleship/battleship-shared/tests/mutation.test.ts" name="Battleship privacy and move validation detect every scripted mutation"/>',
    '<testcase file="product/games/battleship/battleship-shared/tests/mutation.test.ts" name="opening move validation alone cannot certify hidden fleet privacy"/>',
    '<testcase file="product/games/hearts/hearts-shared/tests/mutation.test.ts" name="Hearts scoring detects every scripted mutation"/>',
    '<testcase file="product/games/hearts/hearts-shared/tests/mutation.test.ts" name="opening move validation alone cannot certify the queen penalty"/>',
    '<testcase file="platform/db/db-indexes-shared/tests/mutation.test.ts" name="index retirement protects live data under every scripted mutation"/>',
    '<testcase file="product/permissions/permissions-shared/tests/mutation.test.ts" name="authorization boundaries detect every scripted mutation"/>',
    '<testcase file="product/auth/auth-shared/tests/mutation.test.ts" name="return navigation and pending lifetime reject every scripted mutation"/>',
    '<testcase file="product/play/game-matchmaking-shared/tests/mutation.test.ts" name="multiplayer clock and rating properties kill every scripted mutation"/>',
    '<testcase file="platform/payments/payments-shared/tests/mutation.test.ts" name="paid access rejects every scripted mutation"/>',
    '<testcase file="product/games/connect-four/connect-four-shared/tests/mutation.test.ts" name="the variant model detects every scripted rules mutation"/>',
    '<testcase file="product/games/connect-four/connect-four-shared/tests/mutation.test.ts" name="a syntax-only replay suite cannot certify a scoring change"/>',
    '<testcase file="product/play/game-simulation-shared/tests/mutation.test.ts" name="authority input invariants detect every scripted mutation"/>',
    '<testcase file="product/play/game-puzzle-shared/tests/mutation.test.ts" name="puzzle outcome, rating and rollback invariants detect every scripted mutation"/>',
    '<testcase file="platform/std/assert-shared/tests/mutation.test.ts" name="assert package rejects every scripted mutation"/>',
  ];
  expect(mutationEvidenceFailures(cases)).toEqual([]);
  for (const item of cases) {
    const rest = cases.filter((row) => row !== item).join('');
    for (const bad of [
      '',
      item + item,
      item.replace('/>', '><skipped/></testcase>'),
      item.replace('/tests/', '/unrelated/'),
    ])
      expect(mutationEvidenceFailures([rest, bad])).toHaveLength(1);
  }
});
