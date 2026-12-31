import {
  CI_FAILURE_LABEL,
  failureIssueTitle,
  withRedHistory,
} from './ci-failure-issue';
import { requiredNumber, requiredString } from './json-fields';

export type Gh = (args: readonly string[]) => string;

export const RED_CONCLUSIONS: ReadonlySet<string> = new Set([
  'failure',
  'timed_out',
  'action_required',
  'startup_failure',
  'cancelled',
]);

const PAUSE_HALT_MARKER = 'factory-paused label is active';
export const NIGHTLY_EXPECTED_WITHIN_MS = 26 * 3_600_000;
export const NIGHTLY_ABSENCE_TITLE = 'Verify Nightly has not run on main';

export type CompletedRun = {
  readonly id: number;
  readonly attempt: number;
  readonly name: string;
  readonly displayTitle?: string;
  readonly conclusion: string;
  readonly headSha: string;
  readonly url: string;
  readonly updatedAt: string;
  readonly runNumber?: number;
};

export type FailureIssue = {
  readonly number: string;
  readonly title: string;
  readonly state: string;
  readonly texts: readonly string[];
};

export type MissedReport = {
  readonly run: CompletedRun;
  readonly title: string;
  readonly openIssue: FailureIssue | undefined;
};

export type RunJob = {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string;
  readonly url: string;
  readonly steps: number;
};

export function ranAndFailed(job: RunJob): boolean {
  return (
    RED_CONCLUSIONS.has(job.conclusion) &&
    !(job.conclusion === 'cancelled' && job.steps === 0)
  );
}

export function jsonLines(text: string): unknown[] {
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line): unknown => JSON.parse(line));
}

function parseTrackedJobs(body: string): readonly string[] {
  const matched = /<!-- ci-failure:jobs=(\[[^\n]*?\]) -->/.exec(body);
  if (matched === null) return [];
  try {
    const parsed: unknown = JSON.parse(matched[1] ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((name): name is string => typeof name === 'string')
      : [];
  } catch {
    return [];
  }
}

function reportMarkdown(
  run: CompletedRun,
  failedJobs: readonly RunJob[],
  trackedJobs: readonly string[],
  previousBody: string | null
): { readonly body: string; readonly sig: string } {
  const sig = `<!-- ci-failure:sig=${run.headSha}:${trackedJobs.join(',')} -->`;
  const markdown = [
    `Run: ${run.url} (attempt ${String(run.attempt)})`,
    `Commit: ${run.headSha}`,
    `Conclusion: ${run.conclusion}`,
    '',
    ...failedJobs.map(
      (job) => `- [${job.name}](${job.url}): ${job.conclusion}`
    ),
    '',
    'Monitors found this run in the run history: its completion event filed no report. Read the linked job logs, fix the root cause in a pull request, and add regression coverage. This issue closes automatically once every previously failed job passes on main.',
    '',
    `<!-- ci-failure:jobs=${JSON.stringify(trackedJobs)} -->`,
    sig,
  ].join('\n');
  const marker = `<!-- ci-failure-report:${String(run.id)}:${String(run.attempt)} -->`;
  return {
    body: withRedHistory(markdown, previousBody, run.url, marker),
    sig,
  };
}

export function nightlyAbsenceMarkdown(
  newestCreatedAt: string | undefined,
  dispatchFailure: string
): string {
  return [
    `## ❌ ${NIGHTLY_ABSENCE_TITLE}`,
    '',
    newestCreatedAt === undefined
      ? 'No Verify Nightly run on main exists.'
      : `The newest Verify Nightly run on main was created at ${newestCreatedAt}, more than ${String(NIGHTLY_EXPECTED_WITHIN_MS / 3_600_000)} hours ago.`,
    '',
    'Its schedule did not fire and Monitors could not dispatch it:',
    '',
    '```',
    dispatchFailure.trim(),
    '```',
    '',
    'Check `gh workflow view verify-nightly.yml`, enable it if it is disabled, and dispatch it with `gh workflow run verify-nightly.yml --ref main`. This issue closes when Monitors next dispatches or sees a recent run.',
  ].join('\n');
}

function runJobs(gh: Gh, repo: string, run: CompletedRun): RunJob[] {
  return jsonLines(
    gh([
      'api',
      '-X',
      'GET',
      `repos/${repo}/actions/runs/${String(run.id)}/jobs`,
      '-f',
      'filter=latest',
      '-f',
      'per_page=100',
      '--jq',
      '.jobs[] | {id, name, conclusion, url: .html_url, steps: (.steps | length)} | tojson',
    ])
  ).map((value) => ({
    id: requiredNumber(value, 'id'),
    name: requiredString(value, 'name'),
    conclusion: requiredString(value, 'conclusion'),
    url: requiredString(value, 'url'),
    steps: requiredNumber(value, 'steps'),
  }));
}

export function haltedByPause(
  gh: Gh,
  repo: string,
  run: CompletedRun
): boolean {
  const jobs = runJobs(gh, repo, run).filter((job) =>
    RED_CONCLUSIONS.has(job.conclusion)
  );
  return (
    jobs.length > 0 &&
    jobs.every((job) =>
      gh([
        'api',
        '-X',
        'GET',
        `repos/${repo}/check-runs/${String(job.id)}/annotations`,
        '--jq',
        '.[].message',
      ]).includes(PAUSE_HALT_MARKER)
    )
  );
}

export function createIssue(
  gh: Gh,
  options: { repo: string; title: string; body: string; owner: string }
): void {
  gh([
    'label',
    'create',
    CI_FAILURE_LABEL,
    '--repo',
    options.repo,
    '--color',
    'b60205',
    '--description',
    'A workflow failed on main; the factory repairs it',
    '--force',
  ]);
  gh([
    'issue',
    'create',
    '--repo',
    options.repo,
    '--title',
    options.title,
    '--label',
    CI_FAILURE_LABEL,
    ...(options.owner ? ['--assignee', options.owner] : []),
    '--body',
    options.body,
  ]);
}

export function fileMissedReport(
  gh: Gh,
  options: { repo: string; owner: string; report: MissedReport }
): void {
  const { repo, report } = options;
  const jobs = runJobs(gh, repo, report.run);
  const failed = jobs.filter(ranAndFailed);
  const succeeded = new Set(
    jobs.filter((job) => job.conclusion === 'success').map((job) => job.name)
  );
  const prevBody = report.openIssue?.texts[0] ?? null;
  const prevTracked = prevBody === null ? [] : parseTrackedJobs(prevBody);
  const nextTracked = [
    ...new Set([
      ...prevTracked.filter((name) => !succeeded.has(name)),
      ...failed.map((job) => job.name),
    ]),
  ].sort();
  const { body, sig } = reportMarkdown(
    report.run,
    failed,
    nextTracked,
    prevBody
  );
  if (report.openIssue === undefined) {
    createIssue(gh, { repo, title: report.title, body, owner: options.owner });
    return;
  }
  gh([
    'issue',
    'edit',
    report.openIssue.number,
    '--repo',
    repo,
    '--body',
    body,
  ]);
  if (prevBody === null || !prevBody.includes(sig))
    gh([
      'issue',
      'comment',
      report.openIssue.number,
      '--repo',
      repo,
      '--body',
      body,
    ]);
}

export function closeIfRecovered(
  gh: Gh,
  repo: string,
  latest: CompletedRun,
  issues: readonly FailureIssue[]
): string | undefined {
  if (
    latest.conclusion !== 'success' ||
    (latest.displayTitle ?? latest.name).includes(' · diagnostic')
  )
    return undefined;
  const open = issues.find(
    (issue) =>
      issue.state === 'OPEN' && issue.title === failureIssueTitle(latest.name)
  );
  if (open === undefined) return undefined;
  const jobs = runJobs(gh, repo, latest);
  const succeeded = new Set(
    jobs.filter((job) => job.conclusion === 'success').map((job) => job.name)
  );
  const tracked = parseTrackedJobs(open.texts[0] ?? '');
  const recovered =
    tracked.length > 0
      ? tracked.every((name) => succeeded.has(name))
      : jobs.length > 0 && jobs.every((job) => job.conclusion === 'success');
  if (!recovered) return undefined;
  gh([
    'issue',
    'close',
    open.number,
    '--repo',
    repo,
    '--comment',
    `Recovered in ${latest.url} (attempt ${String(latest.attempt)}) at commit \`${latest.headSha}\`.`,
  ]);
  return `closed recovered issue #${open.number} from ${latest.url}`;
}
