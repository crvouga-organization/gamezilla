import { assert } from '@platform/assert-shared/singleton';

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

function readArrayField(
  value: unknown,
  field: string
): readonly unknown[] | null {
  if (typeof value !== 'object' || value === null || !(field in value)) {
    return null;
  }
  const candidate: unknown = Reflect.get(value, field);
  return Array.isArray(candidate) ? candidate : null;
}

function readStringField(value: unknown, field: string): string | null {
  if (typeof value !== 'object' || value === null || !(field in value)) {
    return null;
  }
  const candidate: unknown = Reflect.get(value, field);
  return typeof candidate === 'string' ? candidate : null;
}

function metricDataPoints(metric: unknown): readonly unknown[] {
  if (typeof metric !== 'object' || metric === null) return [];
  const all: unknown[] = [];
  for (const field of METRIC_DATA_FIELDS) {
    if (!(field in metric)) continue;
    const points = readArrayField(Reflect.get(metric, field), 'dataPoints');
    if (points !== null) all.push(...points);
  }
  return all;
}

function isCriticalAttribute(attribute: unknown): boolean {
  const key = readStringField(attribute, 'key');
  if (key === null || typeof attribute !== 'object' || attribute === null) {
    return false;
  }
  const value = readStringField(Reflect.get(attribute, 'value'), 'stringValue');
  if (value === null) return false;
  if (key === 'app.http.status_class') return value === '5xx';
  if (key === 'app.outcome') return FAILURE_OUTCOMES.has(value);
  if (key === 'app.mutation.outcome') return value === 'failed';
  if (key === 'telemetry.outcome') return value === 'failure';
  return false;
}

function isCriticalMetric(metric: unknown): boolean {
  const points = metricDataPoints(metric);
  if (points.length === 0) return false;
  const name = readStringField(metric, 'name');
  if (
    name !== null &&
    CRITICAL_METRIC_PREFIXES.some((prefix) => name.startsWith(prefix))
  ) {
    return true;
  }
  return points.some((point) => {
    const attributes = readArrayField(point, 'attributes');
    return attributes !== null && attributes.some(isCriticalAttribute);
  });
}

function parseOtlpMetricsPayload(payload: ArrayBuffer):
  | { readonly parsed: true; readonly resources: readonly unknown[] | null }
  | {
      readonly parsed: false;
    } {
  if (payload.byteLength === 0) return { parsed: true, resources: [] };
  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return { parsed: false };
  }
  return {
    parsed: true,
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
  if (!result.parsed) return true;
  if (result.resources === null) return true;
  return scopeMetricsOf(result.resources).some(
    (metric) => metricDataPoints(metric).length > 0
  );
}

export function shouldExportMetricPayload(
  payload: ArrayBuffer,
  sampleRatio: number,
  random: () => number
): boolean {
  assert.inRange(sampleRatio, 0, 1, 'metric sampleRatio must be within [0, 1]');
  const result = parseOtlpMetricsPayload(payload);
  if (!result.parsed || result.resources === null) {
    return sampleRatio >= 1 || random() < sampleRatio;
  }
  const metrics = scopeMetricsOf(result.resources);
  if (!metrics.some((metric) => metricDataPoints(metric).length > 0)) {
    return false;
  }
  if (sampleRatio >= 1) return true;
  if (metrics.some(isCriticalMetric)) return true;
  return random() < sampleRatio;
}
