// @io-wall-ok dynamic filesystem
import { readFileSync } from 'node:fs';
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

export const workflow = checked(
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
export const ciFailureJob = present(
  workflow.jobs['ci-failure-issues'],
  "workflow.jobs['ci-failure-issues']"
);
export const stepWith = present(
  present(ciFailureJob.steps?.[0], "ci-failure-issues job's steps[0]").with,
  "ci-failure-issues job's steps[0].with"
);
export const script = checked(
  isString,
  stepWith['script'],
  'the ci-failure-issues script'
);
const NOW = Date.parse('2026-12-07T12:00:00Z');

export function execute(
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

export type Entry = {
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

export function reporter(owner = 'owner') {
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
