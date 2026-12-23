import type { MetricSource } from '@pkgs/observability-archive-shared-ts/metric-archive';
import type { MetricAttributes } from '@pkgs/observability-archive-shared-ts/otlp-metric-points';

export type RuleQuestion = {
  readonly source: MetricSource;
  readonly environment: string;
  readonly nowMs: number;
};

export type Firing = {
  readonly labels: MetricAttributes;
  readonly value: number;
};

export type AlertSeverity = 'page' | 'ticket';

export type AlertRule = {
  readonly key: string;
  readonly name: string;
  readonly severity: AlertSeverity;
  readonly owner: string;
  readonly covers: readonly string[];
  readonly summary: string;
  readonly runbook: string;
  readonly investigate: string;
  readonly window: string;
  readonly productionOnly: boolean;
  readonly metrics: readonly string[];
  readonly firing: (question: RuleQuestion) => Promise<readonly Firing[]>;
};

export function ruleKey(policyName: string): string {
  let hash = 0x811c9dc5;
  for (const char of policyName) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  }
  return `slo-${hash.toString(16).padStart(8, '0')}`;
}

export function percent(share: number): string {
  return `${String(Math.round(share * 1000) / 10)}%`;
}
