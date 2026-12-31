import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { present } from '@platform/assert-shared/present';
import {
  arrayOf,
  checked,
  isAny,
  isString,
  objectOf,
  optional,
  recordOf,
} from './checked-shape';

const workflow = checked(
  objectOf({
    on: objectOf({
      workflow_run: objectOf({
        workflows: arrayOf(isString),
        branches: arrayOf(isString),
      }),
    }),
    jobs: recordOf(
      objectOf({
        if: optional(isString),
        steps: optional(arrayOf(objectOf({ with: optional(recordOf(isAny)) }))),
      })
    ),
  }),
  Bun.YAML.parse(
    readFileSync(
      new URL(
        '../../../../.github/workflows/ci-failure-issues.yml',
        import.meta.url
      ),
      'utf8'
    )
  ),
  'ci-failure-issues.yml'
);
const ciFailureJob = present(
  workflow.jobs['ci-failure-issues'],
  "workflow.jobs['ci-failure-issues']"
);
const stepWith = present(
  present(ciFailureJob.steps?.[0], "ci-failure-issues job's steps[0]").with,
  "ci-failure-issues job's steps[0].with"
);
const script = checked(
  isString,
  stepWith['script'],
  'the ci-failure-issues script'
);
const NOW = Date.parse('2026-12-07T12:00:00Z');

function execute(
  github: unknown,
  context: unknown,
  process: unknown
): Promise<void> {
  return runInNewContext(`(async () => {${script}})()`, {
    github,
    context,
    process,
  });
}

type Entry = {
  number: number;
  title: string;
  body: string;
  labels: { name: string }[];
  user: { login: string };
  state: 'open' | 'closed';
  created_at: string;
  assignees: string[] | undefined;
};

type IssueQuery = { state?: string; labels?: string; creator?: string };

type NewEntry = {
  title: string;
  body: string;
  labels: string[];
  assignees?: string[];
};

function matches(issue: Entry, query: IssueQuery): boolean {
  return (
    (query.state === undefined ||
      query.state === 'all' ||
      issue.state === query.state) &&
    (query.labels === undefined ||
      issue.labels.some((label) => label.name === query.labels)) &&
    (query.creator === undefined || issue.user.login === query.creator)
  );
}

function issueOf(number: number, entry: NewEntry, createdAt: string): Entry {
  return {
    number,
    title: entry.title,
    body: entry.body,
    labels: entry.labels.map((name) => ({ name })),
    user: { login: 'github-actions[bot]' },
    state: 'open',
    created_at: createdAt,
    assignees: entry.assignees,
  };
}

function runContext() {
  return {
    repo: { owner: 'owner', repo: 'repo' },
    payload: {
      workflow: { name: 'Infra' },
      workflow_run: {
        id: 46357145523,
        workflow_id: 100,
        run_attempt: 1,
        run_number: 734,
        event: 'push',
        path: '.github/workflows/infra.yml',
        name: 'Infra · push',
        head_branch: 'main',
        head_repository: { full_name: 'owner/repo' },
        head_sha: 'abc',
        html_url: 'https://example.test/run/46357145523',
        conclusion: 'failure',
        updated_at: new Date(NOW).toISOString(),
      },
    },
  };
}

function labelMethods(issues: Entry[]) {
  const issueNamed = (number: number) =>
    present(
      issues.find((issue) => issue.number === number),
      `issue #${String(number)}`
    );
  return {
    addLabels: async (entry: { issue_number: number; labels: string[] }) => {
      const issue = issueNamed(entry.issue_number);
      for (const name of entry.labels) {
        if (!issue.labels.some((label) => label.name === name)) {
          issue.labels.push({ name });
        }
      }
    },
    removeLabel: async (entry: { issue_number: number; name: string }) => {
      const issue = issueNamed(entry.issue_number);
      issue.labels = issue.labels.filter((label) => label.name !== entry.name);
    },
  };
}

function issueRestMethods(
  issues: Entry[],
  comments: { issue_number: number; body: string }[]
) {
  return {
    listForRepo: (query: IssueQuery) =>
      issues.filter((issue) => matches(issue, query)),
    listComments: (query: { issue_number: number }) =>
      comments.filter((comment) => comment.issue_number === query.issue_number),
    listLabelsForRepo: () => [{ name: 'ci-failure' }],
    createLabel: async () => {},
    create: async (entry: NewEntry) => {
      issues.push(
        issueOf(issues.length + 1, entry, new Date(NOW).toISOString())
      );
    },
    update: async (entry: {
      issue_number: number;
      body?: string;
      state?: 'open' | 'closed';
    }) => {
      const target = present(
        issues.find((issue) => issue.number === entry.issue_number),
        `issue #${String(entry.issue_number)}`
      );
      if (entry.body !== undefined) target.body = entry.body;
      if (entry.state !== undefined) target.state = entry.state;
    },
    createComment: async (entry: { issue_number: number; body: string }) => {
      comments.push(entry);
    },
    ...labelMethods(issues),
  };
}

function reporter(owner = 'owner') {
  const issues: Entry[] = [];
  const comments: { issue_number: number; body: string }[] = [];
  const jobRuns: {
    name: string;
    conclusion: string;
    html_url: string;
    steps?: unknown[];
  }[] = [
    {
      name: 'Foundation',
      conclusion: 'failure',
      html_url: 'https://example.test/job',
    },
  ];
  const recentRuns: { id: number; run_number: number }[] = [];
  const context = runContext();
  const github = {
    paginate: async (method: (params: unknown) => unknown, params: unknown) =>
      method(params),
    rest: {
      actions: {
        listJobsForWorkflowRun: () => jobRuns,
        listWorkflowRuns: async () => ({
          data: { workflow_runs: recentRuns },
        }),
      },
      issues: issueRestMethods(issues, comments),
    },
  };
  const seed = (title: string, labels: string[], minutesAgo: number) => {
    issues.push(
      issueOf(
        issues.length + 1,
        { title, body: '', labels },
        new Date(NOW - minutesAgo * 60_000).toISOString()
      )
    );
  };
  return {
    issues,
    comments,
    jobRuns,
    recentRuns,
    context,
    seed,
    run: () => execute(github, context, { env: { CI_TRIAGE_OWNER: owner } }),
  };
}

const labelNames = (issue: Entry | undefined) =>
  present(issue, 'issue').labels.map((label) => label.name);

// regression: important-ci-failures-without-issues
test('Infra failure upserts issue in place, preserves red history, and comments only on signature change', async () => {
  const report = reporter();
  await report.run();
  await report.run();
  expect(report.issues).toHaveLength(1);
  expect(report.comments).toHaveLength(0);
  expect(present(report.issues[0], 'report.issues[0]').title).toBe(
    'Infra is failing on main'
  );
  expect(present(report.issues[0], 'report.issues[0]').body).toContain(
    '[Foundation](https://example.test/job)'
  );
  report.context.payload.workflow_run.run_attempt = 2;
  await report.run();
  await report.run();
  expect(report.issues).toHaveLength(1);
  expect(report.issues[0]?.body).toContain('attempt 2');
  expect(report.comments).toHaveLength(0);
  report.context.payload.workflow_run.head_sha = 'def';
  report.context.payload.workflow_run.id = 46357145525;
  report.context.payload.workflow_run.html_url =
    'https://example.test/run/46357145525';
  await report.run();
  expect(report.issues).toHaveLength(1);
  expect(report.comments).toHaveLength(1);
  expect(report.issues[0]?.body).toContain('red-runs=2');
  expect(report.issues[0]?.body).toContain(
    'red-since=https://example.test/run/46357145523'
  );
});

test('completion reporting covers all main workflows without running failed source', () => {
  expect(workflow.on.workflow_run.workflows).toEqual([
    'Verify Nightly',
    'Release',
    'Infra',
    'Health',
    'Monitors',
    'Ops',
    'UI Quality',
    'Mobile',
    'Browser Contracts',
    'Exploratory Testing',
    'Regression Testing',
    'Prod SQL',
    'Experience Walkthroughs',
    'Code Scanning',
  ]);
  expect(workflow.on.workflow_run.branches).toEqual(['main']);
  expect(ciFailureJob.if).toContain(
    "github.event.workflow_run.head_branch == 'main'"
  );
  expect(ciFailureJob.if).toContain(
    'github.event.workflow_run.head_repository.full_name == github.repository'
  );
  expect(ciFailureJob.if).toContain(
    "github.event.workflow_run.conclusion == 'cancelled'"
  );
  expect(ciFailureJob.if).toContain(
    "github.event.workflow_run.conclusion == 'success'"
  );
  expect(script).not.toContain('exec(');
});

test('only trusted scheduled UI failures create one reproducible issue per workflow', async () => {
  const report = reporter();
  const { workflow, workflow_run: run } = report.context.payload;
  workflow.name = 'UI Quality';
  run.path = '.github/workflows/ui-quality.yml';
  for (const event of ['pull_request', 'merge_group', 'workflow_dispatch']) {
    run.event = event;
    await report.run();
  }
  run.event = 'schedule';
  run.head_repository.full_name = 'fork/repo';
  await report.run();
  expect(report.issues).toHaveLength(0);
  run.head_repository.full_name = 'owner/repo';
  await report.run();
  await report.run();
  expect(report.issues).toHaveLength(1);
  expect(report.issues[0]?.body).toContain(
    'experience:coverage --policy sweep --seed 734'
  );
  expect(report.issues[0]?.body).toContain('ui-quality-report-46357145523-1');
  expect(report.comments).toHaveLength(0);
  run.run_attempt++;
  await report.run();
  expect(report.issues).toHaveLength(1);
  expect(report.issues[0]?.body).toContain('ui-quality-report-46357145523-2');
});

test('cancelled runs open issues unless superseded by a newer run', async () => {
  const report = reporter();
  report.context.payload.workflow_run.conclusion = 'cancelled';
  report.recentRuns.push({ id: 99999, run_number: 735 });
  await report.run();
  expect(report.issues).toHaveLength(0);
  report.recentRuns.length = 0;
  await report.run();
  expect(report.issues).toHaveLength(1);
});

// regression: release-issue-tracks-a-job-that-never-ran
test('a cancelled run tracks only jobs that ran, so the issue closes once they pass', async () => {
  const report = reporter();
  const run = report.context.payload.workflow_run;
  const jobs = (promote: string, migrate: string) =>
    report.jobRuns.splice(
      0,
      report.jobRuns.length,
      { name: 'Promote', conclusion: promote, html_url: 'j1', steps: [{}] },
      { name: 'Migrate', conclusion: migrate, html_url: 'j2', steps: [] }
    );
  run.conclusion = 'cancelled';
  jobs('cancelled', 'cancelled');
  await report.run();
  const issue = present(report.issues[0], 'report.issues[0]');
  expect(issue.body).toContain('<!-- ci-failure:jobs=["Promote"] -->');
  run.conclusion = 'success';
  jobs('success', 'skipped');
  await report.run();
  expect(issue.state).toBe('closed');
});

test('a job that could not start is still a failure', async () => {
  const report = reporter();
  report.jobRuns[0] = {
    name: 'Foundation',
    conclusion: 'startup_failure',
    html_url: 'j',
    steps: [],
  };
  await report.run();
  expect(report.issues[0]?.body).toContain('jobs=["Foundation"]');
});

test('success auto-closes only when every tracked failed job succeeded on a non-diagnostic run', async () => {
  const report = reporter();
  await report.run();
  expect(report.issues[0]?.state).toBe('open');
  report.context.payload.workflow_run.conclusion = 'success';
  report.context.payload.workflow_run.name = 'Infra · diagnostic';
  report.jobRuns[0] = {
    name: 'Foundation',
    conclusion: 'success',
    html_url: 'https://example.test/job',
  };
  await report.run();
  expect(report.issues[0]?.state).toBe('open');
  report.context.payload.workflow_run.name = 'Infra · schedule';
  report.jobRuns[0] = {
    name: 'Foundation',
    conclusion: 'skipped',
    html_url: 'https://example.test/job',
  };
  await report.run();
  expect(report.issues[0]?.state).toBe('open');
  report.jobRuns[0] = {
    name: 'Foundation',
    conclusion: 'success',
    html_url: 'https://example.test/job',
  };
  await report.run();
  expect(report.issues[0]?.state).toBe('closed');
  expect(report.comments.at(-1)?.body).toContain('Recovered in');
});

test('fork main failures cannot update the production workflow issue', async () => {
  const report = reporter();
  await report.run();
  report.context.payload.workflow_run.head_repository.full_name = 'fork/repo';
  await report.run();
  expect(report.issues.map((issue) => issue.title)).toEqual([
    'Infra is failing on main',
    'Infra is failing on fork/repo:main',
  ]);
});

test('an issue read failure propagates without creating a duplicate', async () => {
  await expect(
    execute(
      {
        paginate: async () => {
          throw new Error('Forbidden');
        },
        rest: { issues: {} },
      },
      reporter().context,
      {}
    )
  ).rejects.toThrow('Forbidden');
});

test('failure reporting keeps the job token because a repository secret is rejected on this workflow_run', () => {
  expect(stepWith['github-token']).toBeUndefined();
  expect(script).not.toContain('secrets.');
  expect(script).not.toContain('${{');
});

// regression: ci-failure-issue-titled-by-run-name
test('every run of a workflow shares its issue whatever the run is titled', async () => {
  const report = reporter();
  await report.run();
  report.context.payload.workflow_run.id = 46357145524;
  report.context.payload.workflow_run.name = 'Infra · manual';
  await report.run();
  expect(report.issues.map((issue) => issue.title)).toEqual([
    'Infra is failing on main',
  ]);
  expect(report.issues[0]?.body).toContain('ci-failure-report:46357145524:1');
  expect(report.comments).toHaveLength(0);
});

test('a new failure issue is labeled ci-failure without auto-pausing on multiple failures', async () => {
  const report = reporter();
  for (const name of ['Health', 'Release', 'Verify Nightly']) {
    report.seed(`${name} is failing on main`, ['ci-failure'], 10);
  }
  await report.run();
  const created = report.issues.find(
    (issue) => issue.title === 'Infra is failing on main'
  );
  expect(labelNames(created)).toEqual(['ci-failure']);
  expect(
    report.issues.find((issue) => issue.title === 'Software factory control')
  ).toBeUndefined();
});

test('a recurring failure removes stale triage label', async () => {
  const report = reporter();
  report.seed('Infra is failing on main', ['ci-failure', 'triage'], 5);
  await report.run();
  expect(report.issues).toHaveLength(1);
  expect(report.comments).toHaveLength(1);
  expect(labelNames(report.issues[0])).toEqual(['ci-failure']);
});

test('suppresses Release and Infra failure issues while manual factory-paused is active without hiding other failures', async () => {
  const report = reporter();
  report.seed('Software factory control', ['factory-paused'], 5);
  await report.run();
  report.context.payload.workflow.name = 'Release';
  await report.run();
  expect(report.issues.map((issue) => issue.title)).toEqual([
    'Software factory control',
  ]);
  report.context.payload.workflow.name = 'Verify Nightly';
  await report.run();
  expect(report.issues.map((issue) => issue.title)).toEqual([
    'Software factory control',
    'Verify Nightly is failing on main',
  ]);
});

// regression: failure-issues-assigned-to-organization
test('no workflow falls back to the repository owner, which can be an organization GitHub cannot assign', () => {
  const directory = new URL('../../../../.github/workflows/', import.meta.url);
  const owners = readdirSync(directory).flatMap((name) =>
    [
      ...readFileSync(new URL(name, directory), 'utf8').matchAll(
        /\b(?:CI_TRIAGE_OWNER|NIGHTLY_OWNER): (.+)/g
      ),
    ].map((found) => `${name}: ${found[1]}`)
  );
  expect(owners.length).toBeGreaterThan(0);
  expect(
    owners.filter((owner) => !owner.endsWith(': ${{ vars.CI_TRIAGE_OWNER }}'))
  ).toEqual([]);
});

test('a failure issue names an assignee only when a triage owner is configured', async () => {
  const unassigned = reporter('');
  await unassigned.run();
  expect(unassigned.issues).toHaveLength(1);
  expect(unassigned.issues[0]?.assignees).toBeUndefined();
  const assigned = reporter('maintainer');
  await assigned.run();
  expect(assigned.issues[0]?.assignees).toEqual(['maintainer']);
});
