import { HISTOGRAM_BOUNDARIES } from '@platform/observability-shared/metric-contract';
import {
  alertedObjective,
  bundleIssues,
  standardAlerts,
} from '@platform/openslo-shared/alert-policy';
import { evidenceScheduleIssue } from '@platform/openslo-shared/evaluate';
import type { OpenSloDoc, Slo } from '@platform/openslo-shared/model';
import { parseDuration } from '@platform/openslo-shared/window';
import type { AlertRule } from './alert-rule';
import {
  EMITTED_METRICS,
  type EmittedMetric,
  emittedMetric,
  matcherIssues,
} from './emitted-metrics';
import { freshnessIssues } from './evidence-freshness';
import { tierOf, tiersFor } from './slo-alerts';
import type { Indicator, Matcher, MetricIndicator } from './slo-indicators';
import { INDICATORS, isSampled, metricIndicators } from './slo-indicators';

export type ObjectiveFile = {
  readonly path: string;
  readonly live: boolean;
  readonly doc: OpenSloDoc;
};

export function catalogIssues(
  files: readonly ObjectiveFile[]
): readonly string[] {
  const issues: string[] = [];
  const names = INDICATORS.map((i) => i.sli);
  for (const [i, name] of names.entries()) {
    if (names.indexOf(name) !== i)
      issues.push(`the catalog names indicator ${name} twice`);
  }
  for (const file of files) issues.push(...bindingIssues(file));
  const liveSlis = new Set(
    files.flatMap((file) =>
      file.live ? file.doc.slos.map((slo) => slo.indicator) : []
    )
  );
  for (const entry of INDICATORS) {
    if (!liveSlis.has(entry.sli)) {
      issues.push(
        `the catalog binds indicator ${entry.sli}, which no SLO of a live objective file uses`
      );
    }
  }
  for (const indicator of metricIndicators())
    issues.push(...indicatorIssues(indicator));
  issues.push(...freshnessIssues());
  for (const file of files) issues.push(...policyIssues(file));
  for (const file of files) issues.push(...scheduleIssues(file));
  return issues;
}

const DAY_MS = 86_400_000;

function scheduleIssues(file: ObjectiveFile): readonly string[] {
  const issues: string[] = [];
  for (const slo of file.doc.slos) {
    const durationMs = parseDuration(slo.timeWindow.duration);
    const days = durationMs === null ? Number.NaN : durationMs / DAY_MS;
    const issue = evidenceScheduleIssue(slo, days);
    if (issue !== null) issues.push(`${file.path}: ${issue}`);
  }
  return issues;
}

function bindingIssues(file: ObjectiveFile): readonly string[] {
  const issues: string[] = [];
  for (const slo of file.doc.slos) {
    const bound = INDICATORS.some((i) => i.sli === slo.indicator);
    if (file.live && !bound) {
      issues.push(
        `${file.path}: SLO ${slo.name} uses indicator ${slo.indicator}, which the catalog (product/infrastructure/infra-observability-server/src/slo-indicators.ts) does not bind to an instrument`
      );
    }
    if (!file.live && bound) {
      issues.push(
        `${file.path}: indicator ${slo.indicator} is in the catalog but this file is not marked "# live"`
      );
    }
  }
  return issues;
}

const TYPE_FOR_KIND: Readonly<Record<MetricIndicator['kind'], string>> = {
  'counter-ratio': 'counter',
  'histogram-under': 'histogram',
  'sample-share': 'gauge',
  'sample-under': 'gauge',
};

export function indicatorIssues(indicator: MetricIndicator): readonly string[] {
  const found = EMITTED_METRICS.find(
    (m) => m.contract.name === indicator.metric
  );
  if (found === undefined) {
    return [`${indicator.sli}: no emitted metric named ${indicator.metric}`];
  }
  return [
    ...typeIssues(indicator, found),
    ...matcherIssuesOf(indicator),
    ...kindIssues(indicator, found),
    ...failureCountIssues(indicator),
  ];
}

function typeIssues(
  indicator: MetricIndicator,
  found: EmittedMetric
): readonly string[] {
  const want = TYPE_FOR_KIND[indicator.kind];
  if (found.contract.type === want) return [];
  return [
    `${indicator.sli}: ${indicator.kind} needs a ${want}, but ${indicator.metric} is a ${found.contract.type}`,
  ];
}

function matcherIssuesOf(indicator: MetricIndicator): readonly string[] {
  const matchers: readonly Matcher[] =
    indicator.kind === 'counter-ratio'
      ? [...indicator.scope, ...indicator.good]
      : indicator.scope;
  const metric = emittedMetric(indicator.metric);
  return matchers.flatMap((matcher) =>
    matcherIssues(metric, matcher).map((issue) => `${indicator.sli}: ${issue}`)
  );
}

function kindIssues(
  indicator: MetricIndicator,
  found: EmittedMetric
): readonly string[] {
  if (indicator.kind === 'counter-ratio') {
    return indicator.good.length === 0
      ? [
          `${indicator.sli}: every event would be good; name what makes one good`,
        ]
      : [];
  }
  if (indicator.kind === 'histogram-under') {
    return boundIssues(
      indicator.sli,
      indicator.underSeconds,
      found.contract.unit
    );
  }
  if (indicator.kind === 'sample-under' && found.contract.unit !== 's') {
    return [
      `${indicator.sli}: a bound in seconds needs a gauge in seconds, not ${found.contract.unit}`,
    ];
  }
  return [];
}

function failureCountIssues(indicator: MetricIndicator): readonly string[] {
  const counts = indicator.failureCounts;
  if (counts === undefined || counts.page >= counts.push) return [];
  return [
    `${indicator.sli}: its failure-count page (${String(counts.page)}) needs at least as many bad events as its push (${String(counts.push)})`,
  ];
}

function boundIssues(
  sli: string,
  seconds: number,
  unit: string
): readonly string[] {
  const issues: string[] = [];
  if (unit !== 's') {
    issues.push(
      `${sli}: a bound in seconds needs a histogram in seconds, not ${unit}`
    );
  }
  if (!HISTOGRAM_BOUNDARIES.includes(seconds)) {
    issues.push(
      `${sli}: ${String(seconds)}s is not a bucket boundary, so no series counts "at most ${String(seconds)}s" (boundaries: ${HISTOGRAM_BOUNDARIES.join(', ')})`
    );
  }
  return issues;
}

function policyIssues(file: ObjectiveFile): readonly string[] {
  const issues: string[] = [];
  for (const slo of file.doc.slos) {
    const indicator: Indicator | undefined = INDICATORS.find(
      (i) => i.sli === slo.indicator
    );
    if (indicator === undefined) continue;
    issues.push(...sloPolicyIssues(file.path, slo, indicator));
  }
  return issues;
}

function sloPolicyIssues(
  path: string,
  slo: Slo,
  indicator: Indicator
): readonly string[] {
  const where = `${path}: SLO ${slo.name}`;
  const issues = tierIssues(slo, where);
  if (slo.objectives.length !== 1) {
    return [
      ...issues,
      `${where} has ${String(slo.objectives.length)} objectives; an alerted SLO has exactly one`,
    ];
  }
  return [
    ...issues,
    ...budgetingIssues(slo, indicator, where),
    ...bundleIssuesOf(slo, where),
  ];
}

function tierIssues(slo: Slo, where: string): readonly string[] {
  try {
    tierOf(slo);
    return [];
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return [`${where}: ${message}`];
  }
}

function budgetingIssues(
  slo: Slo,
  indicator: Indicator,
  where: string
): readonly string[] {
  const issues: string[] = [];
  if (!slo.timeWindow.isRolling)
    issues.push(`${where} must use a rolling window`);
  const sliced = isSampled(indicator);
  if (!sliced && slo.budgetingMethod !== 'Occurrences') {
    issues.push(
      `${where} must be budgeted by Occurrences; counts cannot be sliced`
    );
  }
  if (sliced && slo.budgetingMethod !== 'Timeslices') {
    issues.push(
      `${where} must be budgeted by Timeslices: each sample is one run of a check`
    );
  }
  return issues;
}

function bundleIssuesOf(slo: Slo, where: string): readonly string[] {
  if (alertedObjective(slo).target === 1) return [];
  const tiers = tiersFor(slo);
  return bundleIssues(slo, standardAlerts({ slo, tiers })).map(
    (issue) => `${where}: ${issue}`
  );
}

const RULE_TEXT_FIELDS = [
  'owner',
  'runbook',
  'investigate',
  'summary',
  'window',
] as const;

function ruleFieldIssues(rule: AlertRule, where: string): readonly string[] {
  const issues: string[] = RULE_TEXT_FIELDS.filter(
    (field) => rule[field].trim() === ''
  ).map((field) => `${where} has no ${field}`);
  if (!rule.investigate.startsWith('bun obs ')) {
    issues.push(
      `${where}: its investigate command must be a bun obs command, got "${rule.investigate}"`
    );
  }
  if (rule.metrics.length === 0) issues.push(`${where} reads no metric`);
  const emitted = new Set(EMITTED_METRICS.map((m) => m.contract.name));
  for (const metric of rule.metrics) {
    if (!emitted.has(metric))
      issues.push(`${where} reads ${metric}, which no emitted metric produces`);
  }
  return issues;
}

export function ruleIssues(rules: readonly AlertRule[]): readonly string[] {
  const keys = rules.map((r) => r.key);
  return rules.flatMap((rule) => {
    const where = `alert rule ${rule.key} (${rule.name})`;
    return [
      ...(keys.indexOf(rule.key) === keys.lastIndexOf(rule.key)
        ? []
        : [`${where} is declared twice`]),
      ...ruleFieldIssues(rule, where),
    ];
  });
}
