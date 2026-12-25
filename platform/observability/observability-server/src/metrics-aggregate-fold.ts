import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';

export const MAX_AGGREGATE_SERIES = 4_096;
export const AGGREGATE_INSTANCE_ID = 'aggregate';

export type JsonRecord = Record<string, unknown>;

export type AggregatedSumSeries = {
  readonly kind: 'sum';
  readonly serviceName: string;
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly startTimeUnixNano?: string;
  value: number;
};

export type AggregatedHistogramSeries = {
  readonly kind: 'histogram';
  readonly serviceName: string;
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly startTimeUnixNano?: string;
  readonly explicitBounds: readonly number[];
  readonly bucketCounts: number[];
  count: number;
  sum: number;
};

export type AggregatedGaugeSeries = {
  readonly kind: 'gauge';
  readonly serviceName: string;
  readonly name: string;
  readonly description: string;
  readonly unit: string;
  readonly attributes: Readonly<Record<string, string>>;
  value: number;
  updatedAtMs: number;
};

export type AggregatedSeries =
  | AggregatedSumSeries
  | AggregatedHistogramSeries
  | AggregatedGaugeSeries;

export type AggregateState = {
  readonly startTimeUnixNano: string;
  readonly series: Record<string, AggregatedSeries>;
};

export type PageHighWater =
  | { readonly kind: 'sum'; value: number }
  | {
      readonly kind: 'histogram';
      count: number;
      sum: number;
      readonly bucketCounts: number[];
    };

export type PageMarks = Record<string, PageHighWater>;
export type PageHighWaters = Map<string, PageMarks>;

export function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function nanoString(ms: number): string {
  return String(BigInt(Math.max(0, Math.trunc(ms))) * 1_000_000n);
}

export function isFiniteNumberArray(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item))
  );
}

function stringAttributeValue(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const stringVal = value['stringValue'];
  if (typeof stringVal === 'string') return stringVal;
  const intVal = value['intValue'];
  if (typeof intVal === 'number' || typeof intVal === 'string')
    return String(intVal);
  const dblVal = value['doubleValue'];
  if (typeof dblVal === 'number') return String(dblVal);
  const boolVal = value['boolValue'];
  return typeof boolVal === 'boolean' ? String(boolVal) : undefined;
}

function readAttributes(input: unknown): Record<string, string> {
  if (!Array.isArray(input)) return {};
  const pairs: [string, string][] = [];
  for (const item of input) {
    if (!isRecord(item) || typeof item['key'] !== 'string') continue;
    const text = stringAttributeValue(item['value']);
    if (text !== undefined) pairs.push([item['key'], text]);
  }
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(pairs);
}

function readNumericPoint(point: JsonRecord): number | undefined {
  const dbl = point['asDouble'];
  if (typeof dbl === 'number' && Number.isFinite(dbl)) return dbl;
  const intVal = point['asInt'];
  if (typeof intVal === 'number' && Number.isFinite(intVal)) return intVal;
  if (typeof intVal === 'string' && intVal !== '') {
    const parsed = Number(intVal);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function seriesKeyFor(
  serviceName: string,
  metricName: string,
  attributes: Readonly<Record<string, string>>
): string {
  const canonical = Object.entries(attributes)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\u0001');
  return `${serviceName}\u0000${metricName}\u0000${canonical}`;
}

function canAcceptSeries(state: AggregateState, key: string): boolean {
  return (
    Object.hasOwn(state.series, key) ||
    Object.keys(state.series).length < MAX_AGGREGATE_SERIES
  );
}

function readMeta(metric: JsonRecord) {
  return {
    name: typeof metric['name'] === 'string' ? metric['name'] : '',
    description:
      typeof metric['description'] === 'string' ? metric['description'] : '',
    unit: typeof metric['unit'] === 'string' ? metric['unit'] : '',
  };
}

function isDeltaTemporality(temporality: unknown): boolean {
  return temporality === 1 || temporality === 'AGGREGATION_TEMPORALITY_DELTA';
}

function advanceMark(
  highWater: PageHighWaters,
  pageId: string,
  seriesKey: string,
  mark: PageHighWater
): PageHighWater | undefined {
  const marks = highWater.get(pageId) ?? {};
  highWater.set(pageId, marks);
  const previous = marks[seriesKey];
  marks[seriesKey] = mark;
  return previous;
}

function sumDelta(input: {
  readonly pageId: string | undefined;
  readonly temporality: unknown;
  readonly seriesKey: string;
  readonly value: number;
  readonly highWater: PageHighWaters;
}): number {
  const { pageId, temporality, seriesKey, value, highWater } = input;
  if (isDeltaTemporality(temporality) || pageId === undefined) return value;
  const prev = advanceMark(highWater, pageId, seriesKey, {
    kind: 'sum',
    value,
  });
  if (prev?.kind !== 'sum') return value;
  return value >= prev.value ? value - prev.value : value;
}

function foldSum(input: {
  readonly state: AggregateState;
  readonly highWater: PageHighWaters;
  readonly serviceName: string;
  readonly pageId: string | undefined;
  readonly meta: ReturnType<typeof readMeta>;
  readonly sumBlock: JsonRecord;
  readonly nowMs: number;
  readonly onSeriesDropped: () => void;
}): void {
  const { state, highWater, serviceName, pageId, meta, sumBlock, nowMs } =
    input;
  const points = sumBlock['dataPoints'];
  if (!Array.isArray(points)) return;
  const temporality = sumBlock['aggregationTemporality'];
  for (const point of points) {
    if (!isRecord(point)) continue;
    const raw = readNumericPoint(point);
    if (raw === undefined || raw < 0) continue;
    const attributes = readAttributes(point['attributes']);
    const key = seriesKeyFor(serviceName, meta.name, attributes);
    if (!canAcceptSeries(state, key)) {
      input.onSeriesDropped();
      continue;
    }
    const delta = sumDelta({
      pageId,
      temporality,
      seriesKey: key,
      value: raw,
      highWater,
    });
    const existing = state.series[key];
    if (existing?.kind === 'sum') {
      existing.value += delta;
    } else if (existing === undefined) {
      state.series[key] = {
        kind: 'sum',
        serviceName,
        ...meta,
        attributes,
        startTimeUnixNano: nanoString(nowMs),
        value: delta,
      };
    }
  }
}

function validHistogramTotals(count: number, sum: unknown): sum is number {
  return (
    Number.isFinite(count) &&
    count >= 0 &&
    typeof sum === 'number' &&
    Number.isFinite(sum) &&
    sum >= 0
  );
}

function parseHistogramPoint(point: JsonRecord) {
  const rawBounds = point['explicitBounds'];
  const rawBuckets = point['bucketCounts'];
  const count = Number(point['count']);
  const sum = point['sum'];
  if (!validHistogramTotals(count, sum) || !isFiniteNumberArray(rawBounds))
    return null;
  if (!Array.isArray(rawBuckets) || rawBuckets.length !== rawBounds.length + 1)
    return null;
  const bucketCounts = rawBuckets.map((entry) => Number(entry));
  if (bucketCounts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return { explicitBounds: [...rawBounds], bucketCounts, count, sum };
}

function histogramDeltas(input: {
  readonly pageId: string | undefined;
  readonly temporality: unknown;
  readonly seriesKey: string;
  readonly parsed: NonNullable<ReturnType<typeof parseHistogramPoint>>;
  readonly highWater: PageHighWaters;
}) {
  const { pageId, temporality, seriesKey, parsed, highWater } = input;
  if (isDeltaTemporality(temporality) || pageId === undefined) {
    return {
      count: parsed.count,
      sum: parsed.sum,
      buckets: parsed.bucketCounts,
    };
  }
  const prev = advanceMark(highWater, pageId, seriesKey, {
    kind: 'histogram',
    count: parsed.count,
    sum: parsed.sum,
    bucketCounts: [...parsed.bucketCounts],
  });
  if (
    prev?.kind !== 'histogram' ||
    prev.bucketCounts.length !== parsed.bucketCounts.length ||
    parsed.count < prev.count
  ) {
    return {
      count: parsed.count,
      sum: parsed.sum,
      buckets: parsed.bucketCounts,
    };
  }
  return {
    count: parsed.count - prev.count,
    sum: Math.max(0, parsed.sum - prev.sum),
    buckets: parsed.bucketCounts.map((b, i) =>
      Math.max(0, b - (prev.bucketCounts[i] ?? 0))
    ),
  };
}

function mergeHistogramSeries(
  state: AggregateState,
  key: string,
  meta: {
    readonly serviceName: string;
    readonly name: string;
    readonly description: string;
    readonly unit: string;
    readonly attributes: Readonly<Record<string, string>>;
    readonly explicitBounds: readonly number[];
    readonly startTimeUnixNano: string;
  },
  delta: {
    readonly count: number;
    readonly sum: number;
    readonly buckets: number[];
  }
): void {
  const existing = state.series[key];
  if (existing === undefined) {
    state.series[key] = {
      kind: 'histogram',
      ...meta,
      bucketCounts: [...delta.buckets],
      count: delta.count,
      sum: delta.sum,
    };
    return;
  }
  if (
    existing.kind !== 'histogram' ||
    existing.bucketCounts.length !== delta.buckets.length
  )
    return;
  existing.count += delta.count;
  existing.sum += delta.sum;
  for (let i = 0; i < existing.bucketCounts.length; i++) {
    existing.bucketCounts[i] =
      (existing.bucketCounts[i] ?? 0) + (delta.buckets[i] ?? 0);
  }
}

function foldHistogram(input: {
  readonly state: AggregateState;
  readonly highWater: PageHighWaters;
  readonly serviceName: string;
  readonly pageId: string | undefined;
  readonly meta: ReturnType<typeof readMeta>;
  readonly histBlock: JsonRecord;
  readonly nowMs: number;
  readonly onSeriesDropped: () => void;
}): void {
  const { state, highWater, serviceName, pageId, meta, histBlock, nowMs } =
    input;
  const points = histBlock['dataPoints'];
  if (!Array.isArray(points)) return;
  const temporality = histBlock['aggregationTemporality'];
  for (const point of points) {
    if (!isRecord(point)) continue;
    const parsed = parseHistogramPoint(point);
    if (parsed === null) continue;
    const attributes = readAttributes(point['attributes']);
    const key = seriesKeyFor(serviceName, meta.name, attributes);
    if (!canAcceptSeries(state, key)) {
      input.onSeriesDropped();
      continue;
    }
    const delta = histogramDeltas({
      pageId,
      temporality,
      seriesKey: key,
      parsed,
      highWater,
    });
    mergeHistogramSeries(
      state,
      key,
      {
        serviceName,
        ...meta,
        attributes,
        explicitBounds: parsed.explicitBounds,
        startTimeUnixNano: nanoString(nowMs),
      },
      delta
    );
  }
}

function foldGauge(input: {
  readonly state: AggregateState;
  readonly serviceName: string;
  readonly meta: ReturnType<typeof readMeta>;
  readonly gaugeBlock: JsonRecord;
  readonly nowMs: number;
  readonly onSeriesDropped: () => void;
}): void {
  const { state, serviceName, meta, gaugeBlock, nowMs } = input;
  const points = gaugeBlock['dataPoints'];
  if (!Array.isArray(points)) return;
  for (const point of points) {
    if (!isRecord(point)) continue;
    const raw = readNumericPoint(point);
    if (raw === undefined) continue;
    const attributes = readAttributes(point['attributes']);
    const key = seriesKeyFor(serviceName, meta.name, attributes);
    if (!canAcceptSeries(state, key)) {
      input.onSeriesDropped();
      continue;
    }
    const existing = state.series[key];
    if (existing?.kind === 'gauge') {
      existing.value = raw;
      existing.updatedAtMs = nowMs;
    } else if (existing === undefined) {
      state.series[key] = {
        kind: 'gauge',
        serviceName,
        ...meta,
        attributes,
        value: raw,
        updatedAtMs: nowMs,
      };
    }
  }
}

function foldMetric(input: {
  readonly state: AggregateState;
  readonly highWater: PageHighWaters;
  readonly serviceName: string;
  readonly pageId: string | undefined;
  readonly metric: unknown;
  readonly nowMs: number;
  readonly onSeriesDropped: () => void;
}): void {
  if (!isRecord(input.metric)) return;
  const meta = readMeta(input.metric);
  if (meta.name === '') return;
  if (isRecord(input.metric['sum'])) {
    foldSum({ ...input, meta, sumBlock: input.metric['sum'] });
  } else if (isRecord(input.metric['histogram'])) {
    foldHistogram({ ...input, meta, histBlock: input.metric['histogram'] });
  } else if (isRecord(input.metric['gauge'])) {
    foldGauge({ ...input, meta, gaugeBlock: input.metric['gauge'] });
  }
}

function ingestResourceScopes(input: {
  readonly state: AggregateState;
  readonly highWater: PageHighWaters;
  readonly resourceEntry: unknown;
  readonly defaultServiceName: string;
  readonly nowMs: number;
  readonly onSeriesDropped: () => void;
}): void {
  if (!isRecord(input.resourceEntry)) return;
  const resource = isRecord(input.resourceEntry['resource'])
    ? input.resourceEntry['resource']
    : {};
  const resourceAttrs = readAttributes(resource['attributes']);
  const serviceName =
    resourceAttrs[ATTR.SERVICE_NAME] ?? input.defaultServiceName;
  const pageId = resourceAttrs[ATTR.SERVICE_INSTANCE_ID];
  const scopes = input.resourceEntry['scopeMetrics'];
  if (!Array.isArray(scopes)) return;
  for (const scopeEntry of scopes) {
    if (!isRecord(scopeEntry) || !Array.isArray(scopeEntry['metrics']))
      continue;
    for (const metric of scopeEntry['metrics']) {
      foldMetric({
        state: input.state,
        highWater: input.highWater,
        serviceName,
        pageId,
        metric,
        nowMs: input.nowMs,
        onSeriesDropped: input.onSeriesDropped,
      });
    }
  }
}

export function payloadPageIds(payload: unknown): string[] {
  if (!isRecord(payload) || !Array.isArray(payload['resourceMetrics']))
    return [];
  const pageIds = payload['resourceMetrics'].flatMap((entry: unknown) => {
    if (!isRecord(entry) || !isRecord(entry['resource'])) return [];
    const attributes = readAttributes(entry['resource']['attributes']);
    const pageId = attributes[ATTR.SERVICE_INSTANCE_ID];
    return pageId === undefined ? [] : [pageId];
  });
  return [...new Set(pageIds)];
}

export function ingestOtlpMetricsPayload(input: {
  readonly state: AggregateState;
  readonly highWater: PageHighWaters;
  readonly payload: unknown;
  readonly nowMs: number;
  readonly defaultServiceName: string;
}): { readonly droppedPoints: number } {
  let droppedPoints = 0;
  if (!isRecord(input.payload)) return { droppedPoints };
  const resources = input.payload['resourceMetrics'];
  if (!Array.isArray(resources)) return { droppedPoints };
  for (const resourceEntry of resources) {
    ingestResourceScopes({
      state: input.state,
      highWater: input.highWater,
      resourceEntry,
      defaultServiceName: input.defaultServiceName,
      nowMs: input.nowMs,
      onSeriesDropped: () => {
        droppedPoints += 1;
      },
    });
  }
  return { droppedPoints };
}
