#!/usr/bin/env bun
// @io-wall-ok clock process environment filesystem
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import {
  CI_FAILURE_LABEL,
  failureIssueTitle,
  issueAction,
  withRedHistory,
} from './ci-failure-issue';
import {
  jsonField,
  jsonString,
  requiredNumber,
  requiredString,
} from './json-fields';

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

export type Gh = (args: readonly string[]) => string;

export const EXCLUDED_FROM_SWEEP: ReadonlySet<string> = new Set([
  'verify-pr.yml',
  'verify-merge-queue.yml',
  'factory-scope.yml',
  'pr-checks.yml',
  'ci-failure-issues.yml',
  'verify-full.yml',
]);

export const RED_CONCLUSIONS: ReadonlySet<string> = new Set([
  'failure',
  'timed_out',
  'action_required',
  'startup_failure',
  'cancelled',
]);

export const PAUSE_HALT_MARKER = 'factory-paused label is active';
export const REPORT_SETTLE_MS = 15 * 60_000;
export const NIGHTLY_WORKFLOW = 'verify-nightly.yml';
export const NIGHTLY_EXPECTED_WITHIN_MS = 26 * 3_600_000;
export const NIGHTLY_ABSENCE_TITLE = 'Verify Nightly has not run on main';

export type CompletedRun = {
  readonly id: number;
  readonly attempt: number;
  readonly name: string;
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
};

export function mentionsRun(text: string, runId: number): boolean {
  return new RegExp(`/actions/runs/${String(runId)}(?!\\d)`).test(text);
}

export function parseTrackedJobs(body: string): readonly string[] {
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

export function missedFailureReport(
  latest: CompletedRun | undefined,
  issues: readonly FailureIssue[],
  nowMs: number
): MissedReport | undefined {
  if (latest === undefined || !RED_CONCLUSIONS.has(latest.conclusion))
    return undefined;
  if (nowMs - Date.parse(latest.updatedAt) < REPORT_SETTLE_MS) return undefined;
  if (
    issues.some((issue) =>
      issue.texts.some((text) => mentionsRun(text, latest.id))
    )
  )
    return undefined;
  const title = failureIssueTitle(latest.name);
  const open = issues.find(
    (issue) => issue.state === 'OPEN' && issue.title === title
  );
  return { run: latest, title, openIssue: open };
}

export function nightlyAbsent(
  newestCreatedAt: string | undefined,
  nowMs: number
): boolean {
  return (
    newestCreatedAt === undefined ||
    nowMs - Date.parse(newestCreatedAt) > NIGHTLY_EXPECTED_WITHIN_MS
  );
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

function jsonLines(text: string): unknown[] {
  return text
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line): unknown => JSON.parse(line));
}

export function activeSweptWorkflows(gh: Gh, repo: string): readonly string[] {
  return jsonLines(
    gh([
      'api',
      '--paginate',
      '-X',
      'GET',
      `repos/${repo}/actions/workflows`,
      '-f',
      'per_page=100',
      '--jq',
      '.workflows[] | select(.state == "active" and (.path | startswith(".github/workflows/"))) | {path} | tojson',
    ])
  )
    .map((entry) =>
      requiredString(entry, 'path').slice('.github/workflows/'.length)
    )
    .filter((file) => !EXCLUDED_FROM_SWEEP.has(file))
    .sort();
}

const RUN_FIELDS =
  '{id, attempt: .run_attempt, name, conclusion, headSha: .head_sha, url: .html_url, updatedAt: .updated_at, createdAt: .created_at, runNumber: .run_number}';

function completedRunFrom(value: unknown): CompletedRun {
  const num = jsonField(value, 'runNumber');
  return {
    id: requiredNumber(value, 'id'),
    attempt: requiredNumber(value, 'attempt'),
    name: requiredString(value, 'name'),
    conclusion: requiredString(value, 'conclusion'),
    headSha: requiredString(value, 'headSha'),
    url: requiredString(value, 'url'),
    updatedAt: requiredString(value, 'updatedAt'),
    ...(typeof num === 'number' ? { runNumber: num } : {}),
  };
}

function runSelectFilter(workflow: string, completedOnly: boolean): string {
  const hasDiagnostics =
    workflow === 'health.yml' || workflow === NIGHTLY_WORKFLOW;
  const keepFailure = completedOnly
    ? `(.conclusion as $result | ${JSON.stringify([...RED_CONCLUSIONS])} | index($result) != null) or `
    : '';
  if (workflow === 'ui-quality.yml')
    return 'map(select(.event == "schedule")) | .[:1]';
  return hasDiagnostics
    ? `map(select(${keepFailure}(((.display_title // "") | contains(" · diagnostic")) | not))) | .[:1]`
    : '.';
}

function newestRun<T>(
  gh: Gh,
  query: {
    readonly repo: string;
    readonly workflow: string;
    readonly completedOnly: boolean;
  },
  fromJson: (value: unknown) => T
): T | undefined {
  const { repo, workflow, completedOnly } = query;
  const needsScan =
    workflow === 'health.yml' ||
    workflow === NIGHTLY_WORKFLOW ||
    workflow === 'ui-quality.yml';
  const [first] = jsonLines(
    gh([
      'api',
      '-X',
      'GET',
      `repos/${repo}/actions/workflows/${workflow}/runs`,
      '-f',
      'branch=main',
      ...(completedOnly ? ['-f', 'status=completed'] : []),
      '-f',
      needsScan ? 'per_page=100' : 'per_page=1',
      '--jq',
      `.workflow_runs | ${runSelectFilter(workflow, completedOnly)} | .[] | ${RUN_FIELDS} | tojson`,
    ])
  );
  return first === undefined ? undefined : fromJson(first);
}

function commentBodies(comments: unknown): string[] {
  if (!Array.isArray(comments)) return [];
  return comments.flatMap((entry: unknown) => {
    const body = jsonString(jsonField(entry, 'body'));
    return body === undefined ? [] : [body];
  });
}

export function failureIssues(gh: Gh, repo: string): readonly FailureIssue[] {
  const found: unknown = JSON.parse(
    gh([
      'issue',
      'list',
      '--repo',
      repo,
      '--state',
      'all',
      '--label',
      CI_FAILURE_LABEL,
      '--limit',
      '200',
      '--json',
      'number,title,state,body,comments',
    ]) || '[]'
  );
  if (!Array.isArray(found))
    throw new TypeError('gh issue list did not return a JSON array');
  return found.map((value: unknown) => ({
    number: String(requiredNumber(value, 'number')),
    title: requiredString(value, 'title'),
    state: requiredString(value, 'state'),
    texts: [
      requiredString(value, 'body'),
      ...commentBodies(jsonField(value, 'comments')),
    ],
  }));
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
      '.jobs[] | {id, name, conclusion, url: .html_url} | tojson',
    ])
  ).map((value) => ({
    id: requiredNumber(value, 'id'),
    name: requiredString(value, 'name'),
    conclusion: requiredString(value, 'conclusion'),
    url: requiredString(value, 'url'),
  }));
}

function supersededCancel(
  gh: Gh,
  repo: string,
  workflow: string,
  run: CompletedRun
): boolean {
  if (run.conclusion !== 'cancelled' || run.runNumber === undefined)
    return false;
  const runNumber = run.runNumber;
  const numbers = gh([
    'api',
    '-X',
    'GET',
    `repos/${repo}/actions/workflows/${workflow}/runs`,
    '-f',
    'branch=main',
    '-f',
    'per_page=5',
    '--jq',
    '.workflow_runs[] | .run_number',
  ]);
  return numbers
    .split('\n')
    .some((line) => line.trim() !== '' && Number(line) > runNumber);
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

function createIssue(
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

function fileMissedReport(
  gh: Gh,
  options: { repo: string; owner: string; report: MissedReport }
): void {
  const { repo, report } = options;
  const jobs = runJobs(gh, repo, report.run);
  const failed = jobs.filter((job) => RED_CONCLUSIONS.has(job.conclusion));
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
  gh(['issue', 'edit', report.openIssue.number, '--repo', repo, '--body', body]);
  if (prevBody === null || !prevBody.includes(sig))
    gh(['issue', 'comment', report.openIssue.number, '--repo', repo, '--body', body]);
}

function closeIfRecovered(
  gh: Gh,
  repo: string,
  latest: CompletedRun,
  issues: readonly FailureIssue[]
): string | undefined {
  if (
    latest.conclusion !== 'success' ||
    latest.name.includes(' · diagnostic')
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

function dispatchNightly(gh: Gh, repo: string): string | undefined {
  try {
    gh([
      'api',
      '-X',
      'POST',
      `repos/${repo}/actions/workflows/${NIGHTLY_WORKFLOW}/dispatches`,
      '-f',
      'ref=main',
    ]);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function syncNightlyAbsence(
  gh: Gh,
  options: {
    repo: string;
    owner: string;
    runUrl: string;
    issues: readonly FailureIssue[];
    nowMs: number;
  }
): string {
  const { repo, owner, runUrl, nowMs } = options;
  const newest = newestRun(
    gh,
    { repo, workflow: NIGHTLY_WORKFLOW, completedOnly: false },
    (run) => requiredString(run, 'createdAt')
  );
  const failure = nightlyAbsent(newest, nowMs)
    ? dispatchNightly(gh, repo)
    : undefined;
  const absent = failure !== undefined;
  const markdown = absent ? nightlyAbsenceMarkdown(newest, failure) : '';
  const open = options.issues.filter(
    (issue) => issue.state === 'OPEN' && issue.title === NIGHTLY_ABSENCE_TITLE
  );
  const action = issueAction(
    absent,
    open.map((issue) => issue.number)
  );
  if (action.kind === 'create')
    createIssue(gh, {
      repo,
      title: NIGHTLY_ABSENCE_TITLE,
      body: withRedHistory(markdown, null, runUrl),
      owner,
    });
  else if (action.kind === 'update')
    gh([
      'issue',
      'edit',
      action.issue,
      '--repo',
      repo,
      '--body',
      withRedHistory(markdown, open[0]?.texts[0] ?? null, runUrl),
    ]);
  else if (action.kind === 'close') {
    const comment = nightlyAbsent(newest, nowMs)
      ? `Monitors dispatched Verify Nightly on main: the newest run was created ${newest ?? 'never'}.`
      : `Verify Nightly ran on main at ${newest ?? 'an unknown time'}.`;
    for (const issue of action.issues)
      gh(['issue', 'close', issue, '--repo', repo, '--comment', comment]);
  }
  return `Verify Nightly: newest run on main created ${newest ?? 'never'};${nightlyAbsent(newest, nowMs) && !absent ? ' dispatched a missed run;' : ''} absence issue ${action.kind}.`;
}

function sweepWorkflow(
  workflow: string,
  options: {
    readonly gh: Gh;
    readonly repo: string;
    readonly owner: string;
    readonly nowMs: number;
  },
  issues: readonly FailureIssue[]
): string {
  const { gh, repo, owner, nowMs } = options;
  const latest = newestRun(
    gh,
    { repo, workflow, completedOnly: true },
    completedRunFrom
  );
  if (latest !== undefined) {
    const closed = closeIfRecovered(gh, repo, latest, issues);
    if (closed !== undefined) return `${workflow}: ${closed}.`;
  }
  const report = missedFailureReport(latest, issues, nowMs);
  if (report === undefined)
    return `${workflow}: newest completed run on main ${latest?.url ?? 'none'} (${latest?.conclusion ?? 'none'}) needs no new report.`;
  if (supersededCancel(gh, repo, workflow, report.run))
    return `${workflow}: cancelled run ${report.run.url} was superseded by a newer run.`;
  if (haltedByPause(gh, repo, report.run))
    return `${workflow}: newest completed run on main ${report.run.url} (${report.run.conclusion}) was halted by the factory-paused kill switch and needs no report.`;
  fileMissedReport(gh, { repo, owner, report });
  return `${workflow}: reported ${report.run.url} (${report.run.conclusion}) on ${report.openIssue === undefined ? 'a new issue' : `issue #${report.openIssue.number}`}.`;
}

export function runSweep(options: {
  readonly gh: Gh;
  readonly repo: string;
  readonly owner: string;
  readonly runUrl: string;
  readonly nowMs: number;
}): readonly string[] {
  const issues = failureIssues(options.gh, options.repo);
  const workflows = activeSweptWorkflows(options.gh, options.repo);
  const lines = workflows.map((workflow) =>
    sweepWorkflow(workflow, options, issues)
  );
  return [...lines, syncNightlyAbsence(options.gh, { ...options, issues })];
}

function ghCommand(args: readonly string[]): string {
  const result = spawnSync('gh', [...args], { encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(
      `gh ${args.slice(0, 4).join(' ')} failed: ${result.stderr}`
    );
  return result.stdout.trim();
}

function main(env: NodeJS.ProcessEnv): number {
  const repo = env['GITHUB_REPOSITORY'];
  if (!repo) throw new Error('GITHUB_REPOSITORY is required');
  const lines = runSweep({
    gh: ghCommand,
    repo,
    owner: env['CI_TRIAGE_OWNER'] ?? '',
    runUrl: `${env['GITHUB_SERVER_URL'] ?? 'https://github.com'}/${repo}/actions/runs/${env['GITHUB_RUN_ID'] ?? ''}`,
    nowMs: Date.now(),
  });
  const report = lines.map((line) => `- ${line}`).join('\n');
  printLine(report);
  if (env['GITHUB_STEP_SUMMARY'])
    appendFileSync(
      env['GITHUB_STEP_SUMMARY'],
      `### CI run sweep\n\n${report}\n`
    );
  return 0;
}

if (import.meta.main) process.exit(main(process.env));
