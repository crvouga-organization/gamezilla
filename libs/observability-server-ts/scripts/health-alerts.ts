#!/usr/bin/env bun
// @io-wall-ok filesystem process environment

import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { wallClock } from '@pkgs/clock-shared-ts/wall';
import type { ObjectiveFailure } from '@pkgs/openslo-shared-ts/failure';
import { isObjectiveFailure } from '@pkgs/openslo-shared-ts/failure';
import type { ObsOutcome } from '../src/alert-evidence';
import { buildWorkItemsDocument } from '../src/alert-evidence';
import { alertObsCommand } from '../src/alert-obs-command';
import {
  missingEvidence,
  redact,
  type WorkItem,
  type WorkItemsDocument,
} from '../src/alert-work-items';
import {
  encodeLogBlock,
  renderEvidence,
  renderWorkItems,
} from '../src/alert-work-items-render';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const QUERY_TIMEOUT_MS = 60_000;
const EVIDENCE_BUDGET_MS = 5 * 60_000;
const FAILURES_FILE = /^failures-(.+)\.json$/;

function dirArg(argv: readonly string[]): string {
  const at = argv.indexOf('--dir');
  const given = at === -1 ? undefined : argv[at + 1];
  return resolve(REPO_ROOT, given ?? '.cache/health-alerts');
}

function readFailures(dir: string): {
  readonly environments: readonly string[];
  readonly failures: readonly ObjectiveFailure[];
} {
  if (!existsSync(dir)) throw new Error('Missing objective reports');
  const environments: string[] = [];
  const failures: ObjectiveFailure[] = [];
  for (const name of readdirSync(dir).sort()) {
    const match = FAILURES_FILE.exec(name);
    if (match === null) continue;
    const environment = match[1];
    const parsed: unknown = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    if (
      !environment ||
      !Array.isArray(parsed) ||
      !parsed.every(isObjectiveFailure) ||
      parsed.some((failure) => failure.environment !== environment)
    )
      throw new Error('Invalid or mismatched objective report');
    environments.push(environment);
    failures.push(...parsed);
  }
  if (!environments.length) throw new Error('No objective reports to collect');
  return { environments, failures };
}

function textOutput(value: string | null | undefined): string {
  return value ?? '';
}

function runObs(args: readonly string[]): ObsOutcome {
  const command = alertObsCommand(args, process.env);
  const run = spawnSync(
    process.execPath,
    [join(REPO_ROOT, command.entry), ...command.args],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: QUERY_TIMEOUT_MS,
      maxBuffer: 32 * 1_048_576,
      env: command.env,
    }
  );
  return {
    code: run.error === undefined ? run.status : null,
    stdout: textOutput(run.stdout),
    stderr: textOutput(run.stderr),
  };
}

function main(): void {
  const dir = dirArg(process.argv.slice(2));
  const { environments, failures } = readFailures(dir);
  const startMs = wallClock.now();
  const doc = buildWorkItemsDocument({
    failures,
    environments,
    generatedAt: new Date(startMs).toISOString(),
    ports: {
      obs: runObs,
      report: (evidence) => {
        writeSync(
          process.stdout.fd,
          `### Evidence progress\n\n${renderEvidence(evidence).join('\n')}\n\n`
        );
      },
      nowMs: () => wallClock.now(),
      deadlineMs: startMs + EVIDENCE_BUDGET_MS,
    },
  });
  const markdown = renderWorkItems(doc);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'work-items.json'),
    `${JSON.stringify(doc, null, 2)}\n`
  );
  writeFileSync(join(dir, 'work-items.md'), markdown);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (summary !== undefined && summary !== '')
    appendFileSync(summary, `${markdown}\n`);
  process.stdout.write(`${markdown}\n${encodeLogBlock(doc)}\n`);
}

function writeErrorFallback(error: unknown): void {
  const dir = dirArg(process.argv.slice(2));
  const envRaw = process.env['SECRETS_ENV']?.trim();
  const environment =
    envRaw !== undefined && envRaw.length > 0 ? envRaw : 'prd';
  const message = error instanceof Error ? error.message : String(error);
  const generatedAt = new Date(wallClock.now()).toISOString();
  const fallbackItem: WorkItem = {
    id: `${environment}:alert:health-alerts-error`,
    environment,
    slo: 'alert:health-alerts-error',
    title: `Health alert collection failed in ${environment}`,
    specUri: 'libs/observability-server-ts/scripts/health-alerts.ts',
    whatIsBroken: `Health failed while collecting alert work items in ${environment}: ${redact(message)}`,
    owner: 'observability',
    runbook: 'libs/observability-server-ts/scripts/health-alerts.ts',
    investigate: `bun obs last --since 1h --source prod --env ${environment}`,
    checks: [
      {
        id: 'alert:health-alerts-error',
        kind: 'alert',
        name: 'Health alert evidence collection failed',
        severity: 'page',
        detail: redact(message),
      },
    ],
    numbers: {
      window: 'instant',
      target: null,
      observed: null,
      considered: 1,
      budgetRemaining: null,
      burnRates: [],
    },
    evidence: missingEvidence(null, 'unavailable', message),
    inspect: ['Check OBS_TEMPO_URL / OBS_LOKI_URL / OBS_TEMPO_TOKEN'],
    provesFixed: ['health-alerts.ts completes without error'],
  };
  const doc: WorkItemsDocument = {
    version: 1,
    generatedAt,
    environments: [environment],
    items: [fallbackItem],
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'work-items.json'),
    `${JSON.stringify(doc, null, 2)}\n`
  );
  process.stdout.write(
    `::error::health alerts: the work items failed: ${redact(message)}\n`
  );
  process.exitCode = 1;
}

try {
  main();
} catch (error) {
  writeErrorFallback(error);
}
