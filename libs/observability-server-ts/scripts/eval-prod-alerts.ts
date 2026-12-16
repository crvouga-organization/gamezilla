#!/usr/bin/env bun
// @io-wall-ok filesystem process environment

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
import { buildWorkItemsDocument } from '../src/alert-evidence';
import type { WorkItem, WorkItemsDocument } from '../src/alert-work-items';
import { missingEvidence } from '../src/alert-work-items';
import {
  encodeLogBlock,
  isWorkItemsDocument,
  renderWorkItems,
} from '../src/alert-work-items-render';
import { parseObjectiveFiles } from '../src/objective-files';
import {
  evaluateAlertRules,
  evaluateLiveObjectives,
  mergeWorkItemsDocuments,
  type ObjectiveSourceText,
} from '../src/prod-alert-evaluator';
import { generateAlertRules } from '../src/slo-alert-rules';
import { metricSettings } from '../src/slo-live';

const REPO_ROOT = resolve(import.meta.dir, '../../..');
const QUERY_TIMEOUT_MS = 30_000;
const MAX_RESPONSE_BYTES = 16 * 1_048_576;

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
};

function parseArgs(argv: readonly string[]): EvalArgs {
  return {
    environment:
      flagValue(argv, 'env')?.trim() ||
      process.env['SECRETS_ENV']?.trim() ||
      'prd',
    outPath: resolve(
      REPO_ROOT,
      flagValue(argv, 'out')?.trim() || '.cache/health-alerts/work-items.json'
    ),
    alertsOnly: argv.includes('--alerts-only'),
    failOnAlerts: argv.includes('--fail-on-alerts'),
    mergePath: flagValue(argv, 'merge')?.trim(),
  };
}

async function runEvaluation(): Promise<void> {
  const { environment, outPath, alertsOnly, failOnAlerts, mergePath } =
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
      ports: {
        obs: () => ({ code: null, stdout: '', stderr: '' }),
        report: () => undefined,
        nowMs: () => nowMs,
        deadlineMs: nowMs,
      },
    });
    base = mergeWorkItemsDocuments(base, objectiveDoc.items, generatedAt);
  }
  const ruleItems: readonly WorkItem[] = await evaluateAlertRules({
    rules,
    client,
    environment,
    nowMs,
    scope: 'non-burn',
  });
  const finalDoc = mergeWorkItemsDocuments(base, ruleItems, generatedAt);
  writeOutput({ outPath, doc: finalDoc, alertsOnly });
  const evalFailed = ruleItems.some(
    (item) => item.slo === 'alert:prometheus-evaluation-failed'
  );
  if (evalFailed || (failOnAlerts && ruleItems.length > 0)) {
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
    flagValue(argv, 'env')?.trim() ||
    process.env['SECRETS_ENV']?.trim() ||
    'prd';
  const outPath = resolve(
    REPO_ROOT,
    flagValue(argv, 'out')?.trim() || '.cache/health-alerts/work-items.json'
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
