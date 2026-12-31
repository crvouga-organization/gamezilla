import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { present } from '@platform/assert-shared/present';
import {
  type CompletedRun,
  type FailureIssue,
  type Gh,
  mentionsRun,
  missedFailureReport,
  NIGHTLY_ABSENCE_TITLE,
  nightlyAbsent,
  RED_CONCLUSIONS,
  REPORT_SETTLE_MS,
  runSweep,
} from './ci-run-sweep';

const NOW = Date.parse('2026-12-01T07:00:00Z');

function completed(overrides: Partial<CompletedRun> = {}): CompletedRun {
  return {
    id: 4242,
    attempt: 1,
    name: 'Release',
    conclusion: 'failure',
    headSha: 'c'.repeat(40),
    url: 'https://github.com/o/r/actions/runs/4242',
    updatedAt: '2026-12-01T06:00:00Z',
    ...overrides,
  };
}

function issue(overrides: Partial<FailureIssue> = {}): FailureIssue {
  return {
    number: '7',
    title: 'Release is failing on main',
    state: 'OPEN',
    texts: ['Run: https://github.com/o/r/actions/runs/1000 (attempt 1)'],
    ...overrides,
  };
}

test('a failed run whose completion event filed nothing opens an issue', () => {
  expect(missedFailureReport(completed(), [], NOW)).toEqual({
    run: completed(),
    title: 'Release is failing on main',
    openIssue: undefined,
  });
});

test('a missed failure joins the open issue for its workflow', () => {
  expect(
    missedFailureReport(completed(), [issue()], NOW)?.openIssue?.number
  ).toBe('7');
});

test('a cancelled latest run is red', () => {
  expect(
    missedFailureReport(completed({ conclusion: 'cancelled' }), [], NOW)
  ).toBeDefined();
});

test('green and skipped runs are not reported', () => {
  for (const conclusion of ['success', 'skipped', 'neutral'])
    expect(
      missedFailureReport(completed({ conclusion }), [], NOW)
    ).toBeUndefined();
});

test('a run already reported in any issue, open or closed, body or comment, is never reported twice', () => {
  const reported = [
    issue({
      state: 'CLOSED',
      texts: [
        'first',
        'Run: https://github.com/o/r/actions/runs/4242 (attempt 1)',
      ],
    }),
  ];
  expect(missedFailureReport(completed(), reported, NOW)).toBeUndefined();
});

test('a run id is matched whole, not as a prefix of a longer id', () => {
  expect(mentionsRun('/actions/runs/42420', 4242)).toBe(false);
  expect(mentionsRun('/actions/runs/4242)', 4242)).toBe(true);
});

test('a run that just finished is left to its completion event', () => {
  const fresh = completed({
    updatedAt: new Date(NOW - REPORT_SETTLE_MS + 1).toISOString(),
  });
  expect(missedFailureReport(fresh, [], NOW)).toBeUndefined();
});

test('Verify Nightly is absent after a day and two hours without a run', () => {
  expect(nightlyAbsent('2026-11-30T10:23:00Z', NOW)).toBe(false);
  expect(nightlyAbsent('2026-11-30T04:59:00Z', NOW)).toBe(true);
  expect(nightlyAbsent(undefined, NOW)).toBe(true);
});

type Call = readonly string[];

function jobsAnswerFor(
  path: string,
  annotation: string | undefined
): string | undefined {
  if (path.endsWith('/annotations'))
    return annotation ?? 'Process completed with exit code 1.';
  if (!path.endsWith('/jobs')) return undefined;
  return JSON.stringify({
    id: 1,
    name: 'Promote release',
    conclusion: 'failure',
    url: 'https://github.com/o/r/actions/runs/4242/job/1',
    steps: 5,
  });
}

function dispatcher(failure: string | undefined): {
  readonly dispatches: Call[];
  readonly dispatch: (args: Call) => string;
} {
  const dispatches: Call[] = [];
  const dispatch = (args: Call): string => {
    dispatches.push(args);
    if (failure !== undefined) throw new Error(failure);
    return '';
  };
  return { dispatches, dispatch };
}

function nightlyAnswer(createdAt: string | undefined): string {
  return createdAt === undefined ? '' : JSON.stringify({ createdAt });
}

const ACTIVE_WORKFLOWS = [
  { file: 'deploy.yml', name: 'Release' },
  { file: 'infra.yml', name: 'Infra' },
  { file: 'verify-nightly.yml', name: 'Verify Nightly' },
  { file: 'health.yml', name: 'Health' },
  { file: 'monitors.yml', name: 'Monitors' },
  { file: 'regression-testing.yml', name: 'Regression Testing' },
  { file: 'browser-contracts.yml', name: 'Browser Contracts' },
  { file: 'mobile.yml', name: 'Mobile' },
  { file: 'verify-pr.yml', name: 'Verify PR' },
  { file: 'ci-failure-issues.yml', name: 'CI Failure Issues' },
];

function apiAnswer(
  args: Call,
  options: {
    readonly latest: Record<string, CompletedRun | undefined>;
    readonly nightlyCreatedAt: string | undefined;
    readonly annotation?: string;
    readonly jobConclusion?: string;
  },
  dispatch: (args: Call) => string
): string {
  const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
  if (path.endsWith('/actions/workflows'))
    return ACTIVE_WORKFLOWS.map(({ file, name }) =>
      JSON.stringify({ path: `.github/workflows/${file}`, name })
    ).join('\n');
  if (path.endsWith('/dispatches')) return dispatch(args);
  if (path.endsWith('/jobs') && options.jobConclusion !== undefined)
    return JSON.stringify({
      id: 1,
      name: 'Promote release',
      conclusion: options.jobConclusion,
      url: 'https://github.com/o/r/actions/runs/4242/job/1',
      steps: 5,
    });
  const jobsAnswer = jobsAnswerFor(path, options.annotation);
  if (jobsAnswer !== undefined) return jobsAnswer;
  if (!args.includes('status=completed'))
    return nightlyAnswer(options.nightlyCreatedAt);
  const workflow = /workflows\/([^/]+)\/runs/.exec(path)?.[1] ?? '';
  const run = options.latest[workflow];
  return run === undefined ? '' : JSON.stringify(run);
}

function world(options: {
  readonly latest: Record<string, CompletedRun | undefined>;
  readonly nightlyCreatedAt: string | undefined;
  readonly issues: readonly unknown[];
  readonly annotation?: string;
  readonly dispatchFailure?: string;
  readonly jobConclusion?: string;
}): { readonly gh: Gh; readonly writes: Call[]; readonly dispatches: Call[] } {
  const writes: Call[] = [];
  const { dispatches, dispatch } = dispatcher(options.dispatchFailure);
  const gh: Gh = (args) => {
    if (args[0] === 'issue' && args[1] === 'list')
      return JSON.stringify(options.issues);
    if (args[0] === 'api') return apiAnswer(args, options, dispatch);
    writes.push(args);
    return '';
  };
  return { gh, writes, dispatches };
}

function sweep(gh: Gh): readonly string[] {
  return runSweep({
    gh,
    repo: 'o/r',
    owner: 'triage',
    runUrl: 'https://github.com/o/r/actions/runs/9',
    nowMs: NOW,
  });
}

test('the sweep files one report for a missed Release failure and is idempotent once filed', () => {
  const first = world({
    latest: { 'deploy.yml': completed() },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [],
  });
  sweep(first.gh);
  const created = first.writes.filter(
    (call) => call[0] === 'issue' && call[1] === 'create'
  );
  expect(created).toHaveLength(1);
  expect(created[0]).toContain('Release is failing on main');
  const body = present(
    present(created[0], 'created[0]')[
      present(created[0], 'created[0]').indexOf('--body') + 1
    ],
    "created[0]![created[0]!.indexOf('--body') + 1]"
  );
  expect(body).toContain('/actions/runs/4242');
  expect(body).toContain('Promote release');
  const again = world({
    latest: { 'deploy.yml': completed() },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [
      {
        number: 8,
        title: 'Release is failing on main',
        state: 'OPEN',
        body,
        comments: [],
      },
    ],
  });
  sweep(again.gh);
  expect(again.writes.filter((call) => call[0] === 'issue')).toEqual([]);
});

const DISABLED =
  "HTTP 422: Cannot trigger a 'workflow_dispatch' on a disabled workflow";

const absenceIssue = {
  number: 9,
  title: NIGHTLY_ABSENCE_TITLE,
  state: 'OPEN',
  body: 'earlier',
  comments: [],
};

// regression: missed-nightly-waits-for-manual-dispatch
test('a missed Verify Nightly is dispatched on main instead of waiting for someone to do it', () => {
  const missed = world({
    latest: {},
    nightlyCreatedAt: '2026-11-29T10:23:00Z',
    issues: [],
  });
  const lines = sweep(missed.gh);
  expect(missed.dispatches).toEqual([
    [
      'api',
      '-X',
      'POST',
      'repos/o/r/actions/workflows/verify-nightly.yml/dispatches',
      '-f',
      'ref=main',
    ],
  ]);
  expect(missed.writes).toEqual([]);
  expect(lines.join('\n')).toContain('dispatched a missed run');
});

test('dispatching a missed Verify Nightly closes the open absence issue', () => {
  const missed = world({
    latest: {},
    nightlyCreatedAt: '2026-11-29T10:23:00Z',
    issues: [absenceIssue],
  });
  sweep(missed.gh);
  expect(missed.writes.map((call) => call.slice(0, 3))).toEqual([
    ['issue', 'close', '9'],
  ]);
  expect(missed.writes[0]?.at(-1)).toContain('Monitors dispatched');
});

test('a Verify Nightly that cannot be dispatched opens one issue, refreshes it while absent and closes it when a run appears', () => {
  const absent = world({
    latest: {},
    nightlyCreatedAt: undefined,
    issues: [],
    dispatchFailure: DISABLED,
  });
  sweep(absent.gh);
  const created = absent.writes.filter(
    (call) => call[0] === 'issue' && call[1] === 'create'
  );
  expect(created).toHaveLength(1);
  expect(created[0]).toContain(NIGHTLY_ABSENCE_TITLE);
  expect(created[0]?.join('\n')).toContain(DISABLED);
  const stillAbsent = world({
    latest: {},
    nightlyCreatedAt: '2026-11-29T10:23:00Z',
    issues: [absenceIssue],
    dispatchFailure: DISABLED,
  });
  sweep(stillAbsent.gh);
  expect(stillAbsent.writes.map((call) => call[1])).toEqual(['edit']);
  const back = world({
    latest: {},
    nightlyCreatedAt: '2026-12-01T06:50:00Z',
    issues: [absenceIssue],
  });
  sweep(back.gh);
  expect(back.dispatches).toEqual([]);
  expect(back.writes.map((call) => call.slice(0, 3))).toEqual([
    ['issue', 'close', '9'],
  ]);
});

test('an unreadable run history files nothing and the next tick files it', () => {
  const failing: Gh = (args) => {
    if (args[0] === 'issue' && args[1] === 'list') return '[]';
    throw new Error('GitHub answered 502');
  };
  expect(() => sweep(failing)).toThrow('502');
  const next = world({
    latest: { 'infra.yml': completed({ name: 'Infra', id: 77 }) },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [],
  });
  sweep(next.gh);
  expect(
    next.writes.filter((call) => call[0] === 'issue' && call[1] === 'create')[0]
  ).toContain('Infra is failing on main');
});

test('a run halted by the factory-paused kill switch files no report, while any other failure still does', () => {
  const halted = world({
    latest: { 'infra.yml': completed({ name: 'Infra', id: 78 }) },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [],
    annotation:
      'Automated infrastructure apply halted: the factory-paused label is active on an open issue.',
  });
  const lines = sweep(halted.gh);
  expect(halted.writes.filter((call) => call[0] === 'issue')).toEqual([]);
  expect(lines.join('\n')).toContain(
    'halted by the factory-paused kill switch'
  );
  const real = world({
    latest: { 'infra.yml': completed({ name: 'Infra', id: 79 }) },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [],
  });
  sweep(real.gh);
  expect(
    real.writes.filter((call) => call[0] === 'issue' && call[1] === 'create')
  ).toHaveLength(1);
});

test.each(['success', ...RED_CONCLUSIONS])(
  'a diagnostic with conclusion %s preserves the latest reportable Health failure',
  (conclusion) => {
    const { gh, writes } = world({
      latest: {},
      nightlyCreatedAt: '2026-11-30T10:23:00Z',
      issues: [],
    });
    const failure = {
      id: 42,
      run_attempt: 1,
      name: 'Health',
      conclusion: 'failure',
      head_sha: 'a'.repeat(40),
      html_url: 'https://github.com/o/r/actions/runs/42',
      updated_at: '2026-12-01T06:00:00Z',
      display_title: 'Health · schedule',
    };
    sweep((args) => {
      if (!args.includes('repos/o/r/actions/workflows/health.yml/runs'))
        return gh(args);
      const filter = present(args.at(-1), 'jq filter');
      const rows = [
        {
          ...failure,
          id: 44,
          display_title: 'Health · diagnostic',
          html_url: 'https://github.com/o/r/actions/runs/44',
          conclusion,
        },
        failure,
      ];
      const limit = Number(
        args.find((arg) => arg.startsWith('per_page='))?.split('=')[1]
      );
      const result = spawnSync('jq', ['-r', filter], {
        encoding: 'utf8',
        input: JSON.stringify({ workflow_runs: rows.slice(0, limit) }),
      });
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout;
    });
    const created = writes.find(
      (call) => call[0] === 'issue' && call[1] === 'create'
    );
    expect(created).toContain('Health is failing on main');
    expect(created?.join(' ')).toContain(
      conclusion === 'success' ? '/runs/42' : '/runs/44'
    );
  }
);

test('sweep discovers active workflows dynamically and auto-closes only when every tracked job passed', () => {
  const open = {
    number: 12,
    title: 'Release is failing on main',
    state: 'OPEN',
    body: '<!-- ci-failure:jobs=["Promote release"] -->',
    comments: [],
  };
  const partial = world({
    latest: { 'deploy.yml': completed({ conclusion: 'success' }) },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [open],
    jobConclusion: 'skipped',
  });
  sweep(partial.gh);
  expect(partial.writes.filter((call) => call[1] === 'close')).toEqual([]);
  const recovered = world({
    latest: { 'deploy.yml': completed({ conclusion: 'success' }) },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [open],
    jobConclusion: 'success',
  });
  sweep(recovered.gh);
  expect(recovered.writes.map((call) => call.slice(0, 3))).toEqual([
    ['issue', 'close', '12'],
  ]);
});

test('sweep uses canonical workflow names for issue titles and recovery', () => {
  const mobileFailure = world({
    latest: {
      'mobile.yml': completed({
        id: 5151,
        name: 'Mobile · schedule',
        displayTitle: 'Mobile · schedule',
        url: 'https://github.com/o/r/actions/runs/5151',
      }),
    },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [],
  });
  sweep(mobileFailure.gh);
  const created = mobileFailure.writes.find(
    (call) => call[0] === 'issue' && call[1] === 'create'
  );
  expect(created).toContain('Mobile is failing on main');
  expect(created).not.toContain('Mobile · schedule is failing on main');

  const mobileRecovery = world({
    latest: {
      'mobile.yml': completed({
        id: 5152,
        name: 'Mobile · schedule',
        displayTitle: 'Mobile · schedule',
        conclusion: 'success',
        url: 'https://github.com/o/r/actions/runs/5152',
      }),
    },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [
      {
        number: 21,
        title: 'Mobile is failing on main',
        state: 'OPEN',
        body: '<!-- ci-failure:jobs=["Promote release"] -->',
        comments: [],
      },
    ],
    jobConclusion: 'success',
  });
  sweep(mobileRecovery.gh);
  expect(mobileRecovery.writes.map((call) => call.slice(0, 3))).toEqual([
    ['issue', 'close', '21'],
  ]);
});

test('sweep honors displayTitle for diagnostic runs when checking recovery', () => {
  const diagnosticSuccess = world({
    latest: {
      'health.yml': completed({
        id: 5153,
        name: 'Health · diagnostic',
        displayTitle: 'Health · diagnostic',
        conclusion: 'success',
        url: 'https://github.com/o/r/actions/runs/5153',
      }),
    },
    nightlyCreatedAt: '2026-11-30T10:23:00Z',
    issues: [
      {
        number: 22,
        title: 'Health is failing on main',
        state: 'OPEN',
        body: '<!-- ci-failure:jobs=["Promote release"] -->',
        comments: [],
      },
    ],
    jobConclusion: 'success',
  });
  sweep(diagnosticSuccess.gh);
  expect(
    diagnosticSuccess.writes.filter((call) => call[1] === 'close')
  ).toEqual([]);
});
