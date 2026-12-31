#!/usr/bin/env bun

// @io-wall-ok process environment

import { spawnSync } from 'node:child_process';
import { present } from '@platform/assert-shared/present';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  type HourlyCost,
  judgeHourlyCost,
} from '@product/infra-cost-shared/infra-cost-usage';
import { FACTORY_READY_LABEL } from '@product/infra-observability-server/slo-failure-issues';
import { ENV_FILES } from '@product/infra-shared/envs';
import { envResourceNames } from '@product/infra-shared/naming';
import {
  lastCompleteHour,
  readCloudflareHourlyUsage,
  type UsageWindow,
} from './cloudflare-usage';
import { isJsonRecord } from './json-shape';

const REQUEST_TIMEOUT_MS = 30_000;
const PRODUCTION = 'prd';
const GH_MAX_BUFFER = 20_000_000;

export const HOURLY_COST_LABEL = 'hourly-cost-spike';
export const HOURLY_COST_MARKER = '<!-- hourly-cost-alert:prd -->';
export const HOURLY_ALERT_COOLDOWN_MS = 2 * 3_600_000;

export type Env = Readonly<Record<string, string | undefined>>;
export type GhRunner = (args: readonly string[], input?: string) => string;

export type TrackedIssue = {
  readonly number: number;
  readonly body: string;
  readonly closedAtMs: number | null;
};

export type HourlyIssueAction =
  | { readonly kind: 'create'; readonly title: string; readonly body: string }
  | {
      readonly kind: 'update';
      readonly number: number;
      readonly body: string;
    }
  | { readonly kind: 'cooldown'; readonly number: number }
  | { readonly kind: 'none' };

export type HourlyAlertOutcome = {
  readonly passed: boolean;
  readonly exitCode: 0 | 1;
  readonly action: HourlyIssueAction['kind'] | 'dry-run' | 'error';
};

export type HourlyCostAlertIo = {
  readonly fetch: HttpFetch;
  readonly gh: GhRunner;
  readonly nowMs: () => number;
  readonly env: Env;
  readonly write: (text: string) => void;
};

function amount(value: number): string {
  return String(Math.round(value * 1_000) / 1_000);
}

export function hourlyCostReport(
  cost: HourlyCost,
  window: UsageWindow
): string {
  const verdict = cost.passed ? 'within budget' : 'SPIKE DETECTED';
  const monthly = cost.projectedMonthlyOverageUsd.toFixed(2);
  const hourly = cost.hourlyOverageRunRateUsd.toFixed(4);
  return [
    `### Hourly infrastructure cost: ${verdict}`,
    '',
    `Window: \`${window.from}\` to \`${window.to}\` (UTC). Projected monthly overage run-rate: $${monthly} ($${hourly}/hr).`,
    '',
    '| Check | Measured | Limit | Result |',
    '| --- | --- | --- | --- |',
    ...cost.checks.map(
      (check) =>
        `| ${check.name} | ${amount(check.value)} | ${amount(check.limit)} | ${check.passed ? 'pass' : 'FAIL'} |`
    ),
    '',
  ].join('\n');
}

export function hourlyCostIssueTitle(cost: HourlyCost): string {
  const first = cost.checks.find((check) => !check.passed)?.name;
  return first === undefined
    ? 'Hourly Cloudflare cost spike in prd'
    : `Hourly Cloudflare cost spike in prd: ${first}`;
}

function runUrlFromEnv(env: Env): string | null {
  const repository = env['GITHUB_REPOSITORY']?.trim() ?? '';
  const runId = env['GITHUB_RUN_ID']?.trim() ?? '';
  if (repository === '' || runId === '') return null;
  const server = env['GITHUB_SERVER_URL']?.trim() || 'https://github.com';
  const attempt = env['GITHUB_RUN_ATTEMPT']?.trim();
  const base = `${server}/${repository}/actions/runs/${runId}`;
  return attempt ? `${base}/attempts/${attempt}` : base;
}

export function hourlyCostIssueBody(input: {
  readonly cost: HourlyCost;
  readonly window: UsageWindow;
  readonly runUrl: string | null;
}): string {
  const { cost, window, runUrl } = input;
  const source = runUrl === null ? '' : ` Monitor run: ${runUrl}.`;
  return [
    HOURLY_COST_MARKER,
    `<!-- hourly-cost-alert-window:${window.from}..${window.to} -->`,
    '',
    `Rolling 1-hour Cloudflare analytics crossed an hourly cost spike threshold in **prd**.${source}`,
    '',
    'Investigate abusive clients, retry storms, runaway Durable Object wakeups or storage churn and fix the cause without loosening cost limits. This issue stays open until the cause is fixed and closed.',
    '',
    hourlyCostReport(cost, window).trimEnd(),
  ].join('\n');
}

export function planHourlyCostIssue(input: {
  readonly cost: HourlyCost;
  readonly window: UsageWindow;
  readonly open: readonly TrackedIssue[];
  readonly closed: readonly TrackedIssue[];
  readonly nowMs: number;
  readonly runUrl: string | null;
}): HourlyIssueAction {
  if (input.cost.passed) return { kind: 'none' };
  const body = hourlyCostIssueBody({
    cost: input.cost,
    window: input.window,
    runUrl: input.runUrl,
  });
  const existing = input.open.find((issue) =>
    issue.body.includes(HOURLY_COST_MARKER)
  );
  if (existing !== undefined) {
    return existing.body.trim() === body.trim()
      ? { kind: 'none' }
      : { kind: 'update', number: existing.number, body };
  }
  const recent = input.closed.find(
    (issue) =>
      issue.body.includes(HOURLY_COST_MARKER) &&
      issue.closedAtMs !== null &&
      input.nowMs - issue.closedAtMs < HOURLY_ALERT_COOLDOWN_MS
  );
  if (recent !== undefined) return { kind: 'cooldown', number: recent.number };
  return { kind: 'create', title: hourlyCostIssueTitle(input.cost), body };
}

function required(env: Env, name: string): string {
  const value = env[name]?.trim() ?? '';
  if (value === '') throw new Error(`hourly-cost-alert: ${name} is not set`);
  return value;
}

function listTrackedIssues(
  gh: GhRunner,
  repository: string,
  state: 'open' | 'closed'
): TrackedIssue[] {
  const parsed: unknown = JSON.parse(
    gh([
      'issue',
      'list',
      '--repo',
      repository,
      '--state',
      state,
      '--label',
      HOURLY_COST_LABEL,
      '--limit',
      '50',
      '--json',
      'number,body,closedAt',
    ]) || '[]'
  );
  if (!Array.isArray(parsed)) throw new Error('issue list was not a list');
  return parsed.flatMap((entry: unknown) => {
    if (!isJsonRecord(entry)) return [];
    const { number, body, closedAt } = entry;
    if (typeof number !== 'number' || typeof body !== 'string') return [];
    const closedMs =
      typeof closedAt === 'string' ? Date.parse(closedAt) : Number.NaN;
    return [
      { number, body, closedAtMs: Number.isFinite(closedMs) ? closedMs : null },
    ];
  });
}

function ensureLabels(gh: GhRunner, repository: string): void {
  gh([
    'label',
    'create',
    HOURLY_COST_LABEL,
    '--repo',
    repository,
    '--color',
    'b60205',
    '--description',
    'Rolling 1-hour Cloudflare cost usage crossed a spike threshold',
    '--force',
  ]);
  gh([
    'label',
    'create',
    FACTORY_READY_LABEL,
    '--repo',
    repository,
    '--color',
    '0e8a16',
    '--description',
    'Triaged and ready for autonomous factory execution',
    '--force',
  ]);
}

function createHourlyCostIssue(input: {
  readonly gh: GhRunner;
  readonly repository: string;
  readonly title: string;
  readonly body: string;
  readonly owner: string;
}): void {
  ensureLabels(input.gh, input.repository);
  input.gh(
    [
      'issue',
      'create',
      '--repo',
      input.repository,
      '--title',
      input.title,
      '--label',
      HOURLY_COST_LABEL,
      '--label',
      FACTORY_READY_LABEL,
      ...(input.owner === '' ? [] : ['--assignee', input.owner]),
      '--body-file',
      '-',
    ],
    input.body
  );
}

export function syncHourlyCostIssue(input: {
  readonly cost: HourlyCost;
  readonly window: UsageWindow;
  readonly env: Env;
  readonly gh: GhRunner;
  readonly nowMs: number;
  readonly write: (text: string) => void;
}): HourlyIssueAction {
  required(input.env, 'GH_TOKEN');
  const repository = required(input.env, 'GITHUB_REPOSITORY');
  const action = planHourlyCostIssue({
    cost: input.cost,
    window: input.window,
    open: listTrackedIssues(input.gh, repository, 'open'),
    closed: listTrackedIssues(input.gh, repository, 'closed'),
    nowMs: input.nowMs,
    runUrl: runUrlFromEnv(input.env),
  });
  if (action.kind === 'create') {
    createHourlyCostIssue({
      gh: input.gh,
      repository,
      title: action.title,
      body: action.body,
      owner: input.env['CI_TRIAGE_OWNER']?.trim() ?? '',
    });
    input.write('hourly-cost-alert: opened deduped issue\n');
  } else if (action.kind === 'update') {
    input.gh(
      [
        'issue',
        'edit',
        String(action.number),
        '--repo',
        repository,
        '--body-file',
        '-',
      ],
      action.body
    );
    input.write(`hourly-cost-alert: updated issue #${String(action.number)}\n`);
  } else if (action.kind === 'cooldown') {
    input.write(
      `hourly-cost-alert: issue #${String(action.number)} closed recently; holding reopen\n`
    );
  } else {
    input.write('hourly-cost-alert: spike already tracked with same details\n');
  }
  return action;
}

export async function runHourlyCostAlert(
  io: HourlyCostAlertIo,
  options: { readonly dryRun: boolean }
): Promise<HourlyAlertOutcome> {
  try {
    const names = envResourceNames(
      present(ENV_FILES[PRODUCTION], 'production environment')
    );
    const window = lastCompleteHour(io.nowMs());
    const usage = await readCloudflareHourlyUsage({
      fetch: io.fetch,
      accountId: required(io.env, 'CLOUDFLARE_ACCOUNT_ID'),
      token: required(io.env, 'CLOUDFLARE_ANALYTICS_TOKEN'),
      script: names.worker,
      bucket: names.bucket,
      database: required(io.env, 'HYPERDRIVE_ID'),
      window,
    });
    const cost = judgeHourlyCost(usage);
    io.write(
      `${hourlyCostReport(cost, window)}\n${window.from} to ${window.to}: ${JSON.stringify(usage)}\n`
    );
    if (cost.passed) return { passed: true, exitCode: 0, action: 'none' };
    if (options.dryRun) {
      io.write('hourly-cost-alert: dry-run skipped issue sync\n');
      return { passed: false, exitCode: 1, action: 'dry-run' };
    }
    const action = syncHourlyCostIssue({
      cost,
      window,
      env: io.env,
      gh: io.gh,
      nowMs: io.nowMs(),
      write: io.write,
    });
    return { passed: false, exitCode: 0, action: action.kind };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    io.write(
      `### Hourly infrastructure cost could not be measured\n\n${message}\n`
    );
    return { passed: false, exitCode: 1, action: 'error' };
  }
}

function runGh(args: readonly string[], input?: string): string {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: GH_MAX_BUFFER,
  });
  if (run.error !== undefined || run.status !== 0) {
    const reason = (run.stderr || run.error?.message || '').slice(0, 200);
    throw new Error(`gh ${args[0] ?? ''} ${args[1] ?? ''} failed: ${reason}`);
  }
  return run.stdout.trim();
}

if (import.meta.main) {
  const outcome = await runHourlyCostAlert(
    {
      fetch: createDeadlineFetch({
        fetch: createGlobalHttpClient().fetch,
        timers: wallTimers,
        timeoutMs: REQUEST_TIMEOUT_MS,
      }),
      gh: runGh,
      nowMs: () => wallClock.now(),
      env: process.env,
      write: (text) => {
        process.stdout.write(text);
      },
    },
    { dryRun: process.argv.includes('--dry-run') }
  );
  process.exitCode = outcome.exitCode;
}
