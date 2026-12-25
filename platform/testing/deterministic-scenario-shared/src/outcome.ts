import type { DecisionLog } from '@platform/test-runtime-shared/decisions';
import type { TraceRecord } from '@platform/test-runtime-shared/trace';
import { checksum } from './digest';
import type { ScenarioFailure } from './failure';
import type { Scenario } from './scenario';

type Span = { readonly from: number; readonly to: number };

export type TimelineEntry = {
  readonly step: number;
  readonly action: string;
  readonly args: readonly unknown[];
  readonly fromMs: number;
  readonly toMs: number;
  readonly changed: readonly string[];
  readonly messages: Span;
  readonly choices: Span;
};

type CommandCounts = {
  readonly applied: number;
  readonly skipped: number;
  readonly idle: number;
};

export type ScenarioOutcome = {
  readonly scenario: Scenario;
  readonly failure: ScenarioFailure | null;
  readonly decisions: DecisionLog;
  readonly timeline: readonly TimelineEntry[];
  readonly trace: readonly TraceRecord[];
  readonly observed: unknown;
  readonly features: readonly string[];
  readonly unsupported?: Readonly<Record<string, string>> | undefined;
  readonly checks: Readonly<Record<string, number>>;
  readonly commands: CommandCounts;
  readonly virtualMs: number;
  readonly starvedAdvances: number;
};

export function executionDigest(outcome: ScenarioOutcome): string {
  return checksum(
    JSON.stringify([
      outcome.timeline,
      outcome.observed,
      outcome.trace,
      outcome.decisions.schedule.length,
      outcome.virtualMs,
      outcome.failure?.fingerprint ?? null,
    ])
  );
}

export function firstDivergence(
  left: ScenarioOutcome,
  right: ScenarioOutcome
): string {
  for (const [at, entry] of left.timeline.entries()) {
    if (JSON.stringify(entry) !== JSON.stringify(right.timeline[at]))
      return `step ${String(at)} ${entry.action}`;
  }
  for (const [at, record] of left.trace.entries()) {
    if (JSON.stringify(record) !== JSON.stringify(right.trace[at]))
      return `trace event ${record.type}`;
  }
  return left.failure?.fingerprint === right.failure?.fingerprint
    ? 'final observation'
    : 'failure';
}
