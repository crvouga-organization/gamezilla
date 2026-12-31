#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
// @io-wall-ok process environment filesystem
import { wallClock } from '@platform/clock-shared/wall';
import {
  CI_FAILURE_LABEL,
  failureIssueTitle,
  issueAction,
  withRedHistory,
} from './ci-failure-issue';
import {
  type CompletedRun,
  closeIfRecovered,
  createIssue,
  type FailureIssue,
  fileMissedReport,
  type Gh,
  haltedByPause,
  jsonLines,
  type MissedReport,
  NIGHTLY_ABSENCE_TITLE,
  NIGHTLY_EXPECTED_WITHIN_MS,
  nightlyAbsenceMarkdown,
  RED_CONCLUSIONS,
  type RunJob,
} from './ci-run-sweep-report';
import {
  jsonField,
  jsonString,
  requiredNumber,
  requiredString,
} from './json-fields';

export const REPORT_SETTLE_MS = 15 * 60_000;

export {
  type CompletedRun,
  type FailureIssue,
  type Gh,
  haltedByPause,
  type MissedReport,
  NIGHTLY_ABSENCE_TITLE,
  NIGHTLY_EXPECTED_WITHIN_MS,
  nightlyAbsenceMarkdown,
  RED_CONCLUSIONS,
  type RunJob,
};

function printLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

export const EXCLUDED_FROM_SWEEP: ReadonlySet<string> = new Set([
  'verify-pr.yml',
  'factory-scope.yml',
  'pr-checks.yml',
  'ci-failure-issues.yml',
]);

export const NIGHTLY_WORKFLOW = 'verify-nightly.yml';

export function mentionsRun(text: string, runId: number): boolean {
  return new RegExp(`/actions/runs/${String(runId)}(?!\\d)`).test(text);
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

type SweptWorkflow = { readonly file: string; readonly name: string };

export function activeSweptWorkflows(
  gh: Gh,
  repo: string
): readonly SweptWorkflow[] {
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
      '.workflows[] | select(.state == "active" and (.path | startswith(".github/workflows/"))) | {path, name} | tojson',
    ])
  )
    .map((entry) => ({
      file: requiredString(entry, 'path').slice('.github/workflows/'.length),
      name: requiredString(entry, 'name'),
    }))
    .filter((entry) => !EXCLUDED_FROM_SWEEP.has(entry.file))
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

const RUN_FIELDS =
  '{id, attempt: .run_attempt, name, displayTitle: (.display_title // .name), conclusion, headSha: .head_sha, url: .html_url, updatedAt: .updated_at, createdAt: .created_at, runNumber: .run_number}';

function completedRunFrom(value: unknown, workflowName?: string): CompletedRun {
  const num = jsonField(value, 'runNumber');
  const displayTitle = jsonString(jsonField(value, 'displayTitle'));
  return {
    id: requiredNumber(value, 'id'),
    attempt: requiredNumber(value, 'attempt'),
    name: workflowName ?? requiredString(value, 'name'),
    ...(displayTitle !== undefined ? { displayTitle } : {}),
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

function applyNightlyAction(
  gh: Gh,
  input: {
    readonly repo: string;
    readonly owner: string;
    readonly runUrl: string;
    readonly markdown: string;
    readonly previousBody: string | null;
    readonly closeComment: string;
    readonly action: ReturnType<typeof issueAction>;
  }
): void {
  const { repo, owner, runUrl, markdown, previousBody, action } = input;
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
      withRedHistory(markdown, previousBody, runUrl),
    ]);
  else if (action.kind === 'close')
    for (const issue of action.issues)
      gh([
        'issue',
        'close',
        issue,
        '--repo',
        repo,
        '--comment',
        input.closeComment,
      ]);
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
  const absentBefore = nightlyAbsent(newest, nowMs);
  const failure = absentBefore ? dispatchNightly(gh, repo) : undefined;
  const absent = failure !== undefined;
  const open = options.issues.filter(
    (issue) => issue.state === 'OPEN' && issue.title === NIGHTLY_ABSENCE_TITLE
  );
  const action = issueAction(
    absent,
    open.map((issue) => issue.number)
  );
  const closeComment = absentBefore
    ? `Monitors dispatched Verify Nightly on main: the newest run was created ${newest ?? 'never'}.`
    : `Verify Nightly ran on main at ${newest ?? 'an unknown time'}.`;
  applyNightlyAction(gh, {
    repo,
    owner,
    runUrl,
    markdown: absent ? nightlyAbsenceMarkdown(newest, failure) : '',
    previousBody: open[0]?.texts[0] ?? null,
    closeComment,
    action,
  });
  const dispatched = absentBefore && !absent ? ' dispatched a missed run;' : '';
  return `Verify Nightly: newest run on main created ${newest ?? 'never'};${dispatched} absence issue ${action.kind}.`;
}

function sweepWorkflow(
  workflow: SweptWorkflow,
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
    { repo, workflow: workflow.file, completedOnly: true },
    (value) => completedRunFrom(value, workflow.name)
  );
  if (latest !== undefined) {
    const closed = closeIfRecovered(gh, repo, latest, issues);
    if (closed !== undefined) return `${workflow.file}: ${closed}.`;
  }
  const report = missedFailureReport(latest, issues, nowMs);
  if (report === undefined)
    return `${workflow.file}: newest completed run on main ${latest?.url ?? 'none'} (${latest?.conclusion ?? 'none'}) needs no new report.`;
  if (supersededCancel(gh, repo, workflow.file, report.run))
    return `${workflow.file}: cancelled run ${report.run.url} was superseded by a newer run.`;
  if (haltedByPause(gh, repo, report.run))
    return `${workflow.file}: newest completed run on main ${report.run.url} (${report.run.conclusion}) was halted by the factory-paused kill switch and needs no report.`;
  fileMissedReport(gh, { repo, owner, report });
  return `${workflow.file}: reported ${report.run.url} (${report.run.conclusion}) on ${report.openIssue === undefined ? 'a new issue' : `issue #${report.openIssue.number}`}.`;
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
    nowMs: wallClock.now(),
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
