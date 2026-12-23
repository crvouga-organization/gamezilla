import type {
  InstantSample,
  PrometheusClient,
} from '@platform/observability-shared/prometheus';
import { alertedObjective } from '@platform/openslo-shared/alert-policy';
import { checkObjectiveSpec } from '@platform/openslo-shared/check';
import { measureAlerts } from '@platform/openslo-shared/check-alerts';
import type { ObjectiveFailure } from '@platform/openslo-shared/failure';
import { isLiveObjectiveSource } from '@platform/openslo-shared/live';
import type { OpenSloDoc, Slo } from '@platform/openslo-shared/model';
import { parseOpenSlo } from '@platform/openslo-shared/parse';
import type { ObjectivesBinding } from '@platform/openslo-shared/registry';
import { ENVIRONMENT_PLACEHOLDER } from './alert-links';
import type { AlertRule } from './alert-rule';
import {
  isAlertFiring,
  onlyReportsOwnVerdict,
  sampleSummary,
} from './alert-samples';
import type {
  WorkItem,
  WorkItemCheck,
  WorkItemsDocument,
} from './alert-work-items';
import { missingEvidence, redact } from './alert-work-items';
import type { CiWorkflow } from './ci-workflow-results';
import { alertingBinding } from './slo-alerts';
import { metricMeasures } from './slo-live';

const PRODUCTION_ENVIRONMENTS: ReadonlySet<string> = new Set([
  'prd',
  'production',
]);

const QUERY_BATCH_SIZE = 8;

export type ObjectiveSourceText = {
  readonly path: string;
  readonly text: string;
};

function targetSloForRule(rule: AlertRule): {
  readonly slo: string;
  readonly key: string;
} {
  if (rule.slo !== '') return { slo: rule.slo, key: rule.slo };
  if (rule.covers !== '' && !rule.covers.includes(',')) {
    return { slo: rule.covers, key: rule.covers };
  }
  const alertSlo = `alert:${rule.key}`;
  return { slo: alertSlo, key: alertSlo };
}

function alertNumbers(window: string, considered: number): WorkItem['numbers'] {
  return {
    window,
    target: null,
    observed: null,
    considered,
    budgetRemaining: null,
    burnRates: [],
  };
}

function workItemFromRule(input: {
  readonly rule: AlertRule;
  readonly samples: readonly InstantSample[];
  readonly environment: string;
}): WorkItem {
  const { rule, samples, environment } = input;
  const target = targetSloForRule(rule);
  const severity = rule.route === 'page' ? 'page' : 'ticket';
  const investigate =
    rule.investigate_command === ''
      ? null
      : `${rule.investigate_command} --env ${environment}`;
  const detail = redact(
    `${rule.summary} (${String(samples.length)} firing series: ${sampleSummary(samples)})`
  );
  return {
    id: `${environment}:${target.key}`,
    environment,
    slo: target.slo,
    title: rule.name,
    specUri: rule.runbook_url,
    whatIsBroken: `In ${environment}, ${severity.toUpperCase()} alert "${rule.name}" is firing. ${detail}`,
    owner: rule.owner,
    runbook: rule.runbook_url,
    investigate,
    checks: [
      {
        id: `alert:${target.slo}:${rule.key}`,
        kind: 'alert',
        name: rule.name,
        severity,
        detail,
      },
    ],
    numbers: alertNumbers(rule.for || 'instant', samples.length),
    evidence: missingEvidence(
      investigate,
      'skipped',
      'run the investigate command with observability credentials to inspect matching traces'
    ),
    inspect: [
      `Read the runbook: ${rule.runbook_url}`,
      ...(investigate === null ? [] : [investigate]),
    ],
    provesFixed: [
      `The alert expression evaluates to clear in ${environment} for ${rule.name}`,
    ],
  };
}

function prometheusErrorItem(
  environment: string,
  errors: readonly string[]
): WorkItem {
  const preview = redact(errors.slice(0, 5).join('; '));
  return {
    id: `${environment}:alert:prometheus-evaluation-failed`,
    environment,
    slo: 'alert:prometheus-evaluation-failed',
    title: `Prometheus alert evaluation failed in ${environment}`,
    specUri: 'product/observability-server/src/prod-alert-evaluator.ts',
    whatIsBroken: `In ${environment}, ${String(errors.length)} alert rule queries failed against Prometheus: ${preview}`,
    owner: 'observability',
    runbook: 'product/observability-server/src/prod-alert-evaluator.ts',
    investigate: `bun obs last --since 1h --source prod --env ${environment}`,
    checks: [
      {
        id: 'alert:prometheus-evaluation-failed',
        kind: 'alert',
        name: 'Prometheus alert query evaluation failed',
        severity: 'page',
        detail: preview,
      },
    ],
    numbers: alertNumbers('instant', errors.length),
    evidence: missingEvidence(
      null,
      'unavailable',
      'Prometheus failed to evaluate one or more alert queries'
    ),
    inspect: [
      `Check Prometheus credentials and connectivity for ${environment}`,
    ],
    provesFixed: [
      `All production alert rules evaluate cleanly against Prometheus in ${environment}`,
    ],
  };
}

function applicableRules(input: {
  readonly rules: readonly AlertRule[];
  readonly environment: string;
  readonly scope: 'all' | 'non-burn';
}): readonly AlertRule[] {
  const isProd = PRODUCTION_ENVIRONMENTS.has(input.environment);
  return input.rules.filter((rule) => {
    if (rule.production_only === true && !isProd) return false;
    return input.scope === 'non-burn' ? rule.slo === '' : true;
  });
}

async function queryRule(input: {
  readonly rule: AlertRule;
  readonly client: PrometheusClient;
  readonly environment: string;
  readonly nowMs: number;
  readonly judging: CiWorkflow | undefined;
}): Promise<
  | {
      readonly kind: 'ok';
      readonly item: WorkItem | null;
      readonly blocking: boolean;
    }
  | { readonly kind: 'err'; readonly error: string }
> {
  const expr = input.rule.expr.replaceAll(
    ENVIRONMENT_PLACEHOLDER,
    input.environment
  );
  try {
    const samples = await input.client.instant(expr, input.nowMs);
    if (!isAlertFiring(expr, samples)) {
      return { kind: 'ok', item: null, blocking: false };
    }
    return {
      kind: 'ok',
      blocking: !onlyReportsOwnVerdict(samples, input.judging),
      item: workItemFromRule({
        rule: input.rule,
        samples,
        environment: input.environment,
      }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: 'err', error: `${input.rule.key}: ${message}` };
  }
}

type AlertEvaluationInput = {
  readonly rules: readonly AlertRule[];
  readonly client: PrometheusClient;
  readonly environment: string;
  readonly nowMs: number;
  readonly scope: 'all' | 'non-burn';
};

export async function evaluateAlertGate(
  input: AlertEvaluationInput & { readonly judging?: CiWorkflow | undefined }
): Promise<{
  readonly items: readonly WorkItem[];
  readonly blocking: readonly WorkItem[];
}> {
  const rules = applicableRules(input);
  const fired: { readonly item: WorkItem; readonly blocking: boolean }[] = [];
  const errors: string[] = [];
  const batchCount = Math.ceil(rules.length / QUERY_BATCH_SIZE);
  for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
    const start = batchIndex * QUERY_BATCH_SIZE;
    const batch = rules.slice(start, start + QUERY_BATCH_SIZE);
    const settled = await Promise.all(
      batch.map((rule) =>
        queryRule({
          rule,
          client: input.client,
          environment: input.environment,
          nowMs: input.nowMs,
          judging: input.judging,
        })
      )
    );
    for (const entry of settled) {
      if (entry.kind === 'err') errors.push(entry.error);
      else if (entry.item !== null) {
        fired.push({ item: entry.item, blocking: entry.blocking });
      }
    }
  }
  if (errors.length > 0) {
    const item = prometheusErrorItem(input.environment, errors);
    fired.push({ item, blocking: true });
  }
  return {
    items: fired.map((entry) => entry.item),
    blocking: fired
      .filter((entry) => entry.blocking)
      .map((entry) => entry.item),
  };
}

export async function evaluateAlertRules(
  input: AlertEvaluationInput
): Promise<readonly WorkItem[]> {
  return (await evaluateAlertGate(input)).items;
}

function specNameFromPath(path: string): string {
  const slash = path.lastIndexOf('/');
  const base = slash === -1 ? path : path.slice(slash + 1);
  return base.replace(/\.openslo\.yaml$/, '');
}

function sloResponse(
  binding: ObjectivesBinding,
  slo: Slo,
  lookbackWindow: string
) {
  return binding.alerting === undefined
    ? null
    : binding.alerting.respond({ slo, lookbackWindow });
}

type FailureBase = Pick<
  ObjectiveFailure,
  | 'environment'
  | 'specUri'
  | 'slo'
  | 'sloDisplayName'
  | 'sloDescription'
  | 'window'
>;

function failureBase(
  environment: string,
  file: ObjectiveSourceText,
  slo: Slo | undefined,
  window: string
): FailureBase {
  return {
    environment,
    specUri: file.path,
    slo: slo?.name ?? specNameFromPath(file.path),
    sloDisplayName: slo?.displayName ?? null,
    sloDescription: slo?.description ?? null,
    window,
  };
}

function objectiveFailureFromResult(input: {
  readonly file: ObjectiveSourceText;
  readonly slo: Slo;
  readonly environment: string;
  readonly binding: ObjectivesBinding;
  readonly result: Awaited<
    ReturnType<typeof checkObjectiveSpec>
  >['results'][number];
}): ObjectiveFailure {
  const { file, slo, environment, binding, result } = input;
  return {
    ...failureBase(environment, file, slo, slo.timeWindow.duration),
    check: { kind: 'objective', objective: result.objective },
    target: result.evaluation.target,
    observed: result.evaluation.observed,
    considered: result.evaluation.considered,
    readings: [],
    budgetRemaining: null,
    response: sloResponse(binding, slo, slo.timeWindow.duration),
    detail: result.evaluation.detail,
    noEvidence: result.evaluation.noEvidence,
  };
}

function alertFailureFromResult(input: {
  readonly file: ObjectiveSourceText;
  readonly slo: Slo;
  readonly environment: string;
  readonly binding: ObjectivesBinding;
  readonly alert: Awaited<ReturnType<typeof measureAlerts>>[number];
}): ObjectiveFailure {
  const { file, slo, environment, binding, alert } = input;
  return {
    ...failureBase(environment, file, slo, slo.timeWindow.duration),
    check: {
      kind: 'alert',
      policy: alert.policy,
      severity: alert.firing?.severity ?? 'ticket',
    },
    target: alertedObjective(slo).target,
    observed: null,
    considered: null,
    readings: alert.firing?.readings ?? [],
    budgetRemaining: alert.firing?.budgetRemaining ?? null,
    response:
      alert.firing?.response ??
      sloResponse(binding, slo, slo.timeWindow.duration),
    detail: alert.detail,
    noEvidence: alert.noEvidence,
  };
}

type SpecCheckResult = Awaited<ReturnType<typeof checkObjectiveSpec>>;

function specIssueFailures(input: {
  readonly file: ObjectiveSourceText;
  readonly doc: OpenSloDoc;
  readonly issues: readonly string[];
  readonly environment: string;
}): readonly ObjectiveFailure[] {
  const base = failureBase(
    input.environment,
    input.file,
    input.doc.slos[0],
    'instant'
  );
  return input.issues.map((detail) => ({
    ...base,
    check: { kind: 'objective', objective: 'spec' },
    target: null,
    observed: null,
    considered: null,
    readings: [],
    budgetRemaining: null,
    response: null,
    detail,
  }));
}

function collectObjectiveFailures(input: {
  readonly file: ObjectiveSourceText;
  readonly doc: OpenSloDoc;
  readonly results: SpecCheckResult['results'];
  readonly environment: string;
  readonly binding: ObjectivesBinding;
}): readonly ObjectiveFailure[] {
  return input.results.flatMap((result) => {
    if (result.evaluation.met) return [];
    const slo = input.doc.slos.find((s) => s.name === result.slo);
    if (slo === undefined) return [];
    return [objectiveFailureFromResult({ ...input, slo, result })];
  });
}

async function collectSloAlertFailures(input: {
  readonly file: ObjectiveSourceText;
  readonly doc: OpenSloDoc;
  readonly slo: Slo;
  readonly environment: string;
  readonly binding: ObjectivesBinding;
}): Promise<readonly ObjectiveFailure[]> {
  const alerts = await measureAlerts(input);
  return alerts.flatMap((alert) => {
    if (alert.ok) return [];
    return [alertFailureFromResult({ ...input, alert })];
  });
}

async function evaluateOneLiveFile(input: {
  readonly file: ObjectiveSourceText;
  readonly client: PrometheusClient;
  readonly environment: string;
  readonly nowMs: number;
}): Promise<readonly ObjectiveFailure[]> {
  const { file, client, environment, nowMs } = input;
  const parsed = parseOpenSlo(file.text);
  if (!parsed.ok) {
    throw new Error(`${file.path} is invalid: ${parsed.issues.join('; ')}`);
  }
  const { doc } = parsed;
  const slis = [...new Set(doc.slos.map((s) => s.indicator))];
  const binding: ObjectivesBinding = {
    spec: specNameFromPath(file.path),
    nowMs: () => nowMs,
    measure: metricMeasures({ client, environment, slis }),
    alerting: alertingBinding({ environment }),
  };
  const checked = await checkObjectiveSpec({ text: file.text, binding });
  const alertFailures = await Promise.all(
    doc.slos.map((slo) =>
      collectSloAlertFailures({ file, doc, slo, environment, binding })
    )
  );
  return [
    ...specIssueFailures({ file, doc, issues: checked.issues, environment }),
    ...collectObjectiveFailures({
      file,
      doc,
      results: checked.results,
      environment,
      binding,
    }),
    ...alertFailures.flat(),
  ];
}

export async function evaluateLiveObjectives(input: {
  readonly files: readonly ObjectiveSourceText[];
  readonly client: PrometheusClient;
  readonly environment: string;
  readonly nowMs: number;
}): Promise<readonly ObjectiveFailure[]> {
  const liveFiles = input.files.filter((file) =>
    isLiveObjectiveSource(file.text)
  );
  const failures: ObjectiveFailure[] = [];
  for (const file of liveFiles) {
    failures.push(...(await evaluateOneLiveFile({ ...input, file })));
  }
  return failures;
}

function mergeChecks(
  existing: readonly WorkItemCheck[],
  added: readonly WorkItemCheck[]
): readonly WorkItemCheck[] {
  const seen = new Set(existing.map((check) => check.id));
  const out = [...existing];
  for (const check of added) {
    if (seen.has(check.id)) continue;
    seen.add(check.id);
    out.push(check);
  }
  return out;
}

function mergeEvidence(
  current: WorkItem['evidence'],
  incoming: WorkItem['evidence']
): WorkItem['evidence'] {
  if (current.status === 'collected') return current;
  if (incoming.status === 'collected') return incoming;
  if (current.status === 'skipped' && incoming.status !== 'skipped') {
    return incoming;
  }
  return current;
}

export function mergeWorkItemsDocuments(
  base: WorkItemsDocument,
  extra: readonly WorkItem[],
  generatedAt: string
): WorkItemsDocument {
  const byId = new Map<string, WorkItem>(
    base.items.map((item) => [item.id, item])
  );
  const envs = new Set(base.environments);
  for (const item of extra) {
    envs.add(item.environment);
    const current = byId.get(item.id);
    if (current === undefined) {
      byId.set(item.id, item);
      continue;
    }
    byId.set(item.id, {
      ...current,
      whatIsBroken:
        current.whatIsBroken === '' ? item.whatIsBroken : current.whatIsBroken,
      checks: mergeChecks(current.checks, item.checks),
      evidence: mergeEvidence(current.evidence, item.evidence),
    });
  }
  return {
    version: 1,
    generatedAt,
    environments: [...envs],
    items: [...byId.values()],
  };
}
