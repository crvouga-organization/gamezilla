import { assert } from '@platform/assert-shared/singleton';

const ADAPTIVE_WINDOW_MS = 10 * 60_000;
const DEFAULT_MIN_METRIC_SHARE = 0.001;

const METRIC_DATA_FIELDS = [
  'sum',
  'gauge',
  'histogram',
  'exponentialHistogram',
  'summary',
] as const;

const CRITICAL_METRIC_PREFIXES = [
  'bug_report.',
  'outbox.',
  'telemetry.pipeline.',
  'telemetry.schema.',
  'telemetry.export.',
  'billing.',
] as const;

const FAILURE_OUTCOMES = new Set(['failed', 'failure', 'bad', 'unverified']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readArrayField(
  value: unknown,
  field: string
): readonly unknown[] | null {
  if (!isPlainRecord(value) || !(field in value)) return null;
  const candidate = value[field];
  return Array.isArray(candidate) ? candidate : null;
}

function readStringField(value: unknown, field: string): string | null {
  if (!isPlainRecord(value) || !(field in value)) return null;
  const candidate = value[field];
  return typeof candidate === 'string' ? candidate : null;
}

function metricDataPoints(metric: unknown): readonly unknown[] {
  if (!isPlainRecord(metric)) return [];
  const all: unknown[] = [];
  for (const field of METRIC_DATA_FIELDS) {
    if (!(field in metric)) continue;
    const points = readArrayField(metric[field], 'dataPoints');
    if (points !== null) all.push(...points);
  }
  return all;
}

function isCriticalAttribute(attribute: unknown): boolean {
  const key = readStringField(attribute, 'key');
  if (key === null || !isPlainRecord(attribute)) return false;
  const value = readStringField(attribute['value'], 'stringValue');
  if (value === null) return false;
  if (key === 'app.http.status_class') return value === '5xx';
  if (key === 'app.outcome') return FAILURE_OUTCOMES.has(value);
  if (key === 'app.mutation.outcome') return value === 'failed';
  if (key === 'telemetry.outcome') return value === 'failure';
  return false;
}

function isCriticalMetricName(name: string | null): boolean {
  return (
    name !== null &&
    CRITICAL_METRIC_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

function isCriticalDataPoint(point: unknown): boolean {
  const attributes = readArrayField(point, 'attributes');
  return attributes !== null && attributes.some(isCriticalAttribute);
}

function parseOtlpMetricsPayload(payload: ArrayBuffer):
  | {
      readonly parsed: true;
      readonly root: Record<string, unknown> | null;
      readonly resources: readonly unknown[] | null;
    }
  | { readonly parsed: false } {
  if (payload.byteLength === 0) {
    return { parsed: true, root: null, resources: [] };
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return { parsed: false };
  }
  return {
    parsed: true,
    root: isPlainRecord(decoded) ? decoded : null,
    resources: readArrayField(decoded, 'resourceMetrics'),
  };
}

export function unitSampleFromId(createId: () => string): () => number {
  return () => {
    const id = createId();
    const hex = id.slice(0, 8);
    if (/^[0-9a-f]{8}$/i.test(hex)) {
      return Number.parseInt(hex, 16) / 0x1_0000_0000;
    }
    let hash = 0x811c9dc5;
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0) / 0x1_0000_0000;
  };
}

export function createAdaptiveMetricShare(args: {
  readonly now: () => number;
  readonly targetPerMinute: number;
  readonly minShare?: number;
}) {
  const minShare = args.minShare ?? DEFAULT_MIN_METRIC_SHARE;
  assert.inRange(minShare, 0.0001, 1, 'adaptive metric minShare');
  let windowStartedAt = args.now();
  let reports = 0;
  let share = 1;
  return {
    next(): number {
      if (!Number.isFinite(args.targetPerMinute)) return 1;
      assert.positive(
        args.targetPerMinute,
        'adaptive metric targetPerMinute must be positive'
      );
      const elapsedMs = args.now() - windowStartedAt;
      if (elapsedMs >= ADAPTIVE_WINDOW_MS) {
        const budget = (args.targetPerMinute * elapsedMs) / 60_000;
        share = Math.min(
          1,
          Math.max(minShare, (share * budget) / Math.max(1, reports))
        );
        windowStartedAt = args.now();
        reports = 0;
      }
      reports += 1;
      assert.inRange(share, minShare, 1, 'adaptive metric share');
      return share;
    },
  };
}

function scopeMetricsOf(resources: readonly unknown[]): readonly unknown[] {
  const metrics: unknown[] = [];
  for (const resource of resources) {
    const scopes = readArrayField(resource, 'scopeMetrics');
    if (scopes === null) continue;
    for (const scope of scopes) {
      const list = readArrayField(scope, 'metrics');
      if (list !== null) metrics.push(...list);
    }
  }
  return metrics;
}

export function hasOtlpMetricPoints(payload: ArrayBuffer): boolean {
  const result = parseOtlpMetricsPayload(payload);
  if (!result.parsed || result.resources === null) return true;
  return scopeMetricsOf(result.resources).some(
    (metric) => metricDataPoints(metric).length > 0
  );
}

function scaleIntField(value: unknown, weight: number): unknown {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value * weight);
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return String(Math.round(Number(value) * weight));
  }
  return value;
}

function scaleSumPoint(point: unknown, weight: number): unknown {
  if (!isPlainRecord(point)) return point;
  return {
    ...point,
    ...('asInt' in point
      ? { asInt: scaleIntField(point['asInt'], weight) }
      : {}),
    ...('asDouble' in point && typeof point['asDouble'] === 'number'
      ? { asDouble: point['asDouble'] * weight }
      : {}),
  };
}

function scaleHistogramPoint(point: unknown, weight: number): unknown {
  if (!isPlainRecord(point)) return point;
  const buckets = readArrayField(point, 'bucketCounts');
  return {
    ...point,
    ...('count' in point
      ? { count: scaleIntField(point['count'], weight) }
      : {}),
    ...('sum' in point && typeof point['sum'] === 'number'
      ? { sum: point['sum'] * weight }
      : {}),
    ...(buckets === null
      ? {}
      : {
          bucketCounts: buckets.map((bucket) => scaleIntField(bucket, weight)),
        }),
  };
}

function transformPointList(
  points: readonly unknown[],
  kind: (typeof METRIC_DATA_FIELDS)[number],
  sampled: boolean,
  weight: number
): unknown[] {
  const out: unknown[] = [];
  for (const point of points) {
    if (isCriticalDataPoint(point)) {
      out.push(point);
      continue;
    }
    if (!sampled) continue;
    if (weight <= 1) {
      out.push(point);
    } else if (kind === 'sum') {
      out.push(scaleSumPoint(point, weight));
    } else if (kind === 'histogram') {
      out.push(scaleHistogramPoint(point, weight));
    } else {
      out.push(point);
    }
  }
  return out;
}

function transformMetric(
  metric: unknown,
  sampled: boolean,
  weight: number
): unknown | null {
  if (!isPlainRecord(metric)) return null;
  if (metricDataPoints(metric).length === 0) return null;
  if (isCriticalMetricName(readStringField(metric, 'name'))) return metric;
  let kept = false;
  const next: Record<string, unknown> = { ...metric };
  for (const field of METRIC_DATA_FIELDS) {
    const container = next[field];
    if (!isPlainRecord(container)) continue;
    const points = readArrayField(container, 'dataPoints');
    if (points === null) continue;
    const transformed = transformPointList(points, field, sampled, weight);
    if (transformed.length > 0) kept = true;
    next[field] = { ...container, dataPoints: transformed };
  }
  return kept ? next : null;
}

function transformScope(
  scope: unknown,
  sampled: boolean,
  weight: number
): unknown | null {
  if (!isPlainRecord(scope)) return null;
  const metrics = readArrayField(scope, 'metrics');
  if (metrics === null) return null;
  const outMetrics: unknown[] = [];
  for (const metric of metrics) {
    const transformed = transformMetric(metric, sampled, weight);
    if (transformed !== null) outMetrics.push(transformed);
  }
  return outMetrics.length > 0 ? { ...scope, metrics: outMetrics } : null;
}

function transformResourceMetrics(
  resources: readonly unknown[],
  sampled: boolean,
  weight: number
): { readonly resources: unknown[]; readonly hasPoints: boolean } {
  const outResources: unknown[] = [];
  for (const resource of resources) {
    if (!isPlainRecord(resource)) continue;
    const scopes = readArrayField(resource, 'scopeMetrics');
    if (scopes === null) continue;
    const outScopes = scopes
      .map((scope) => transformScope(scope, sampled, weight))
      .filter((scope) => scope !== null);
    if (outScopes.length > 0) {
      outResources.push({ ...resource, scopeMetrics: outScopes });
    }
  }
  return { resources: outResources, hasPoints: outResources.length > 0 };
}

export type SampledMetricPayload =
  | { readonly export: false }
  | { readonly export: true; readonly body: ArrayBuffer };

export function sampleAndScaleMetricPayload(
  payload: ArrayBuffer,
  sampleRatio: number,
  random: () => number
): SampledMetricPayload {
  assert.inRange(sampleRatio, 0, 1, 'metric sampleRatio must be within [0, 1]');
  const result = parseOtlpMetricsPayload(payload);
  if (!result.parsed || result.root === null || result.resources === null) {
    return sampleRatio >= 1 || random() < sampleRatio
      ? { export: true, body: payload }
      : { export: false };
  }
  const metrics = scopeMetricsOf(result.resources);
  if (!metrics.some((metric) => metricDataPoints(metric).length > 0)) {
    return { export: false };
  }
  if (sampleRatio >= 1) return { export: true, body: payload };
  const sampled = random() < sampleRatio;
  const weight = sampleRatio > 0 ? 1 / sampleRatio : 1;
  const transformed = transformResourceMetrics(
    result.resources,
    sampled,
    weight
  );
  if (!transformed.hasPoints) return { export: false };
  const encoded = new TextEncoder().encode(
    JSON.stringify({
      ...result.root,
      resourceMetrics: transformed.resources,
    })
  );
  return { export: true, body: encoded.buffer };
}

export function shouldExportMetricPayload(
  payload: ArrayBuffer,
  sampleRatio: number,
  random: () => number
): boolean {
  return sampleAndScaleMetricPayload(payload, sampleRatio, random).export;
}
