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
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import { createGlobalHttpClient } from '@pkgs/http-client-shared-ts/global';
import { createPrometheusClient } from '@pkgs/observability-root-shared-ts/prometheus';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import type { EvidencePorts, ObsOutcome } from '../src/alert-evidence';
import {
  buildWorkItemsDocument,
  cacheEvidencePorts,
  collectCommandEvidence,
} from '../src/alert-evidence';
import { alertObsCommand } from '../src/alert-obs-command';
import type { WorkItem, WorkItemsDocument } from '../src/alert-work-items';
import { missingEvidence } from '../src/alert-work-items';
import {
  encodeLogBlock,
  isWorkItemsDocument,
  renderWorkItems,
} from '../src/alert-work-items-render';
import { type CiWorkflow, isCiWorkflow } from '../src/ci-workflow-results';
import { parseObjectiveFiles } from '../src/objective-files';
import {
  evaluateAlertGate,
  evaluateLiveObjectives,
  mergeWorkItemsDocuments,
  type ObjectiveSourceText,
} from '../src/prod-alert-evaluator';
import { generateAlertRules } from '../src/slo-alert-rules';
import { metricSettings } from '../src/slo-live';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const QUERY_TIMEOUT_MS = 30_000;
const OBS_QUERY_TIMEOUT_MS = 20_000;
const EVIDENCE_BUDGET_MS = 90_000;
const MAX_RESPONSE_BYTES = 16 * 1_048_576;

function textOutput(value: string | null | undefined): string {
  return value ?? '';
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed !== undefined && trimmed.length > 0 ? trimmed : undefined;
}

function runObs(args: readonly string[]): ObsOutcome {
  const command = alertObsCommand(args, process.env);
  const run = spawnSync(
    process.execPath,
    [join(REPO_ROOT, command.entry), ...command.args],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: OBS_QUERY_TIMEOUT_MS,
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

function createEvidencePorts(startMs: number): EvidencePorts {
  return cacheEvidencePorts({
    obs: runObs,
    report: () => undefined,
    nowMs: () => wallClock.now(),
    deadlineMs: startMs + EVIDENCE_BUDGET_MS,
  });
}

function attachRuleEvidence(
  ruleItems: readonly WorkItem[],
  ports: EvidencePorts
): readonly WorkItem[] {
  return ruleItems.map((item) =>
    item.evidence.status === 'skipped'
      ? {
          ...item,
          evidence: collectCommandEvidence(item.investigate, ports),
        }
      : item
  );
}

function flagValue(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? undefined : argv[index + 1];
}

function objectiveSources(): readonly ObjectiveSourceText[] {
  const specs = join(REPO_ROOT, 'specs');
  const out: ObjectiveSourceText[] = [];
  for (const context of readdirSync(specs, { withFileTypes: true })) {
    if (!context.isDirectory()) continue;
    for (const file of readdirSync(join(specs, context.name))) {
      if (!file.endsWith('.openslo.yaml')) continue;
      const full = join(specs, context.name, file);
      out.push({
        path: slashPath(full.slice(REPO_ROOT.length + 1)),
        text: readFileSync(full, 'utf8'),
      });
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

function readExistingDocument(
  path: string | undefined
): WorkItemsDocument | null {
  if (path === undefined) return null;
  const full = resolve(REPO_ROOT, path);
  if (!existsSync(full)) return null;
  const parsed: unknown = JSON.parse(readFileSync(full, 'utf8'));
  return isWorkItemsDocument(parsed) ? parsed : null;
}

function buildClient(http: ReturnType<typeof createGlobalHttpClient>) {
  const settings = metricSettings(process.env);
  return createPrometheusClient({
    ...settings,
    fetch: createDeadlineFetch({
      fetch: http.fetch,
      timers: wallTimers,
      timeoutMs: QUERY_TIMEOUT_MS,
    }),
    maxResponseBytes: MAX_RESPONSE_BYTES,
  });
}

function writeOutput(input: {
  readonly outPath: string;
  readonly doc: WorkItemsDocument;
  readonly alertsOnly: boolean;
}): void {
  mkdirSync(dirname(input.outPath), { recursive: true });
  writeFileSync(input.outPath, `${JSON.stringify(input.doc, null, 2)}\n`);
  const markdown = renderWorkItems(input.doc);
  const mdPath = input.outPath.endsWith('.json')
    ? `${input.outPath.slice(0, -5)}.md`
    : `${input.outPath}.md`;
  writeFileSync(mdPath, markdown);
  const summary = process.env['GITHUB_STEP_SUMMARY'];
  if (!input.alertsOnly && summary !== undefined && summary !== '') {
    appendFileSync(summary, `${markdown}\n`);
  }
  process.stdout.write(`${markdown}\n${encodeLogBlock(input.doc)}\n`);
}

type EvalArgs = {
  readonly environment: string;
  readonly outPath: string;
  readonly alertsOnly: boolean;
  readonly failOnAlerts: boolean;
  readonly mergePath: string | undefined;
  readonly judging: CiWorkflow | undefined;
};

function judgingWorkflow(argv: readonly string[]): CiWorkflow | undefined {
  const value = flagValue(argv, 'judging-workflow')?.trim();
  if (value === undefined) return undefined;
  if (!isCiWorkflow(value)) {
    throw new Error(`eval-prod-alerts: unknown workflow ${value}`);
  }
  return value;
}

function parseArgs(argv: readonly string[]): EvalArgs {
  return {
    environment:
      nonEmpty(flagValue(argv, 'env')) ??
      nonEmpty(process.env['SECRETS_ENV']) ??
      'prd',
    outPath: resolve(
      REPO_ROOT,
      nonEmpty(flagValue(argv, 'out')) ?? '.cache/health-alerts/work-items.json'
    ),
    alertsOnly: argv.includes('--alerts-only'),
    failOnAlerts: argv.includes('--fail-on-alerts'),
    mergePath: flagValue(argv, 'merge')?.trim(),
    judging: judgingWorkflow(argv),
  };
}

async function runEvaluation(): Promise<void> {
  const { environment, outPath, alertsOnly, failOnAlerts, mergePath, judging } =
    parseArgs(process.argv.slice(2));
  const nowMs = wallClock.now();
  const generatedAt = new Date(nowMs).toISOString();
  const sources = objectiveSources();
  const parsedDocs = parseObjectiveFiles([...sources]).map((f) => f.doc);
  const rules = generateAlertRules(parsedDocs).groups.flatMap((g) => g.rules);
  const client = buildClient(createGlobalHttpClient());
  let base: WorkItemsDocument = readExistingDocument(mergePath) ?? {
    version: 1,
    generatedAt,
    environments: [environment],
    items: [],
  };
  const ports = createEvidencePorts(nowMs);
  if (!alertsOnly) {
    const failures = await evaluateLiveObjectives({
      files: sources,
      client,
      environment,
      nowMs,
    });
    const objectiveDoc = buildWorkItemsDocument({
      failures,
      environments: [environment],
      generatedAt,
      ports,
    });
    base = mergeWorkItemsDocuments(base, objectiveDoc.items, generatedAt);
  }
  const gate = await evaluateAlertGate({
    rules,
    client,
    environment,
    nowMs,
    scope: 'non-burn',
    judging,
  });
  const ruleItems = attachRuleEvidence(gate.items, ports);
  const finalDoc = mergeWorkItemsDocuments(base, ruleItems, generatedAt);
  writeOutput({ outPath, doc: finalDoc, alertsOnly });
  const evalFailed = ruleItems.some(
    (item) => item.slo === 'alert:prometheus-evaluation-failed'
  );
  if (evalFailed || (failOnAlerts && gate.blocking.length > 0)) {
    process.exitCode = 1;
  }
}

function fallbackWorkItem(environment: string, message: string): WorkItem {
  return {
    id: `${environment}:alert:eval-prod-alerts-failed`,
    environment,
    slo: 'alert:eval-prod-alerts-failed',
    title: `Production alert evaluator failed in ${environment}`,
    specUri: 'libs/observability-server-ts/scripts/eval-prod-alerts.ts',
    whatIsBroken: `Failed to evaluate production SLOs/alerts in ${environment}: ${message}`,
    owner: 'observability',
    runbook: 'libs/observability-server-ts/scripts/eval-prod-alerts.ts',
    investigate: `bun obs last --since 1h --source prod --env ${environment}`,
    checks: [
      {
        id: 'alert:eval-prod-alerts-failed',
        kind: 'alert',
        name: 'Production alert evaluator failed',
        severity: 'page',
        detail: message,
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
    inspect: [
      'Check OBS_PROMETHEUS_URL / OBS_PROMETHEUS_USER / OBS_TEMPO_TOKEN',
    ],
    provesFixed: ['eval-prod-alerts.ts completes without error'],
  };
}

function writeFallbackOnError(error: unknown): never {
  const argv = process.argv.slice(2);
  const environment =
    nonEmpty(flagValue(argv, 'env')) ??
    nonEmpty(process.env['SECRETS_ENV']) ??
    'prd';
  const outPath = resolve(
    REPO_ROOT,
    nonEmpty(flagValue(argv, 'out')) ?? '.cache/health-alerts/work-items.json'
  );
  const message = error instanceof Error ? error.message : String(error);
  const generatedAt = new Date(wallClock.now()).toISOString();
  const existing = readExistingDocument(outPath);
  const doc = mergeWorkItemsDocuments(
    existing ?? {
      version: 1,
      generatedAt,
      environments: [environment],
      items: [],
    },
    [fallbackWorkItem(environment, message)],
    generatedAt
  );
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`);
  process.stdout.write(`::error title=SLO watch::${message}\n`);
  process.exitCode = 1;
  throw error;
}

runEvaluation().catch((error: unknown) => {
  try {
    writeFallbackOnError(error);
  } catch {
    process.exitCode = 1;
  }
});
