import { recordMetricsDocument } from '@product/infra-observability-server/metric-records';
import type { FeatureVerdict } from '@product/infra-observability-server/synthetic-checks';
import {
  checkResults,
  checkResultsRequest,
  SYNTHETIC_CHECK_DIMENSION,
  SYNTHETIC_CHECK_METRIC,
} from '@product/infra-observability-server/synthetic-checks';
import type { EvidenceRecord } from '@platform/conformance-shared/evidence';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { MetricSource } from '@platform/observability-archive-shared/metric-archive';
import { gaugeSeries } from '@platform/observability-archive-shared/metric-query';
import { is } from '@platform/observability-archive-shared/metric-selector';
import { ATTR } from '@platform/observability-shared/attributes';

const CONFIRM_LOOKBACK_MS = 30 * 60_000;

export function featureVerdicts(input: {
  readonly featureUris: readonly string[];
  readonly records: readonly EvidenceRecord[];
}): readonly FeatureVerdict[] {
  return input.featureUris.map((featureUri) => ({
    featureUri,
    statuses: input.records
      .filter((record) => record.specUri === featureUri)
      .flatMap((record) => record.obligations.map((o) => o.status)),
  }));
}

export type RecordOutcome =
  | {
      readonly recorded: true;
      readonly checks: number;
      readonly names: readonly string[];
    }
  | { readonly recorded: false; readonly reason: string };

function reasonOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export async function recordCheckResults(input: {
  readonly verdicts: readonly FeatureVerdict[];
  readonly environment: string;
  readonly version: string;
  readonly store: ObjectStore;
  readonly nowMs: number;
}): Promise<RecordOutcome> {
  const results = checkResults(input.verdicts);
  if (results.length === 0) {
    return { recorded: false, reason: 'the run selected no live feature' };
  }
  const document = checkResultsRequest({
    results,
    environment: input.environment,
    atMs: input.nowMs,
    version: input.version,
  });
  try {
    await recordMetricsDocument(input.store, document);
  } catch (cause) {
    return {
      recorded: false,
      reason: `the telemetry archive did not store the results (${reasonOf(cause)})`,
    };
  }
  return {
    recorded: true,
    checks: results.length,
    names: results.map((result) => result.check),
  };
}

export type ConfirmOutcome =
  | { readonly confirmed: true }
  | { readonly confirmed: false; readonly reason: string };

export async function confirmCheckResults(input: {
  readonly checks: readonly string[];
  readonly environment: string;
  readonly version: string;
  readonly sinceMs: number;
  readonly source: MetricSource;
  readonly nowMs: number;
}): Promise<ConfirmOutcome> {
  const window = {
    fromMs: Math.min(input.sinceMs, input.nowMs - CONFIRM_LOOKBACK_MS),
    toMs: input.nowMs,
  };
  let points: Awaited<ReturnType<MetricSource['points']>>;
  try {
    points = await input.source.points(window, [SYNTHETIC_CHECK_METRIC.name]);
  } catch (cause) {
    return {
      confirmed: false,
      reason: `the telemetry archive could not be read: ${reasonOf(cause)}`,
    };
  }
  const selector = {
    name: SYNTHETIC_CHECK_METRIC.name,
    where: [
      is(ATTR.DEPLOYMENT_ENVIRONMENT_NAME, input.environment),
      is(ATTR.SERVICE_VERSION, input.version),
    ],
  };
  const found = new Set(
    gaugeSeries(points, selector, window, [SYNTHETIC_CHECK_DIMENSION]).map(
      (series) => series.labels[SYNTHETIC_CHECK_DIMENSION] ?? ''
    )
  );
  const missing = input.checks.filter((name) => !found.has(name));
  if (missing.length === 0) return { confirmed: true };
  return {
    confirmed: false,
    reason: `${String(missing.length)} of ${String(input.checks.length)} recorded checks were not found in the telemetry archive (${missing.join(', ')})`,
  };
}
