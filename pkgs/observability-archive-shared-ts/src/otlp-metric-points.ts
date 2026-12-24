export type MetricAttributes = Readonly<Record<string, string>>;

export type Temporality = 'cumulative' | 'delta';

export type CounterPoint = {
  readonly kind: 'counter';
  readonly name: string;
  readonly attributes: MetricAttributes;
  readonly temporality: Temporality;
  readonly startMs: number;
  readonly atMs: number;
  readonly value: number;
};

export type GaugePoint = {
  readonly kind: 'gauge';
  readonly name: string;
  readonly attributes: MetricAttributes;
  readonly atMs: number;
  readonly value: number;
};

export type HistogramPoint = {
  readonly kind: 'histogram';
  readonly name: string;
  readonly attributes: MetricAttributes;
  readonly temporality: Temporality;
  readonly startMs: number;
  readonly atMs: number;
  readonly count: number;
  readonly sum: number;
  readonly bounds: readonly number[];
  readonly counts: readonly number[];
};

export type MetricPoint = CounterPoint | GaugePoint | HistogramPoint;

type Json = Record<string, unknown>;

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: unknown, field: string): readonly unknown[] {
  if (!isJson(value)) return [];
  const found = value[field];
  return Array.isArray(found) ? found : [];
}

function nanosToMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value))
    return Math.floor(value / 1e6);
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    return value.length <= 6 ? 0 : Number(value.slice(0, value.length - 6));
  }
  return null;
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function anyValueText(value: unknown): string | null {
  if (!isJson(value)) return null;
  if (typeof value['stringValue'] === 'string') return value['stringValue'];
  if (typeof value['boolValue'] === 'boolean')
    return String(value['boolValue']);
  const number = numberOf(value['intValue'] ?? value['doubleValue']);
  return number === null ? null : String(number);
}

export function otlpAttributes(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of Array.isArray(value) ? value : []) {
    if (!isJson(entry) || typeof entry['key'] !== 'string') continue;
    const text = anyValueText(entry['value']);
    if (text !== null) out[entry['key']] = text;
  }
  return out;
}

function temporalityOf(value: unknown): Temporality {
  return value === 1 || value === 'AGGREGATION_TEMPORALITY_DELTA'
    ? 'delta'
    : 'cumulative';
}

function pointValue(point: Json): number | null {
  return numberOf(point['asDouble'] ?? point['asInt']);
}

function sumPoints(
  name: string,
  block: Json,
  resource: MetricAttributes,
  out: MetricPoint[]
): void {
  const monotonic = block['isMonotonic'] === true;
  const temporality = temporalityOf(block['aggregationTemporality']);
  for (const raw of list(block, 'dataPoints')) {
    if (!isJson(raw)) continue;
    const atMs = nanosToMs(raw['timeUnixNano']);
    const value = pointValue(raw);
    if (atMs === null || value === null) continue;
    const attributes = { ...resource, ...otlpAttributes(raw['attributes']) };
    if (!monotonic) {
      out.push({ kind: 'gauge', name, attributes, atMs, value });
      continue;
    }
    out.push({
      kind: 'counter',
      name,
      attributes,
      temporality,
      startMs: nanosToMs(raw['startTimeUnixNano']) ?? atMs,
      atMs,
      value,
    });
  }
}

function gaugePoints(
  name: string,
  block: Json,
  resource: MetricAttributes,
  out: MetricPoint[]
): void {
  for (const raw of list(block, 'dataPoints')) {
    if (!isJson(raw)) continue;
    const atMs = nanosToMs(raw['timeUnixNano']);
    const value = pointValue(raw);
    if (atMs === null || value === null) continue;
    out.push({
      kind: 'gauge',
      name,
      attributes: { ...resource, ...otlpAttributes(raw['attributes']) },
      atMs,
      value,
    });
  }
}

function numbers(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const out: number[] = [];
  for (const item of value) {
    const number = numberOf(item);
    if (number === null) return null;
    out.push(number);
  }
  return out;
}

function histogramPoints(
  name: string,
  block: Json,
  resource: MetricAttributes,
  out: MetricPoint[]
): void {
  const temporality = temporalityOf(block['aggregationTemporality']);
  for (const raw of list(block, 'dataPoints')) {
    const point = isJson(raw) ? histogramPoint(name, raw, temporality) : null;
    if (point === null) continue;
    out.push({
      ...point,
      attributes: { ...resource, ...point.attributes },
    });
  }
}

type Buckets = { readonly bounds: number[]; readonly counts: number[] };

function bucketsOf(raw: Json): Buckets | null {
  const bounds = numbers(raw['explicitBounds'] ?? []);
  const counts = numbers(raw['bucketCounts'] ?? []);
  if (bounds === null || counts === null) return null;
  if (counts.length !== 0 && counts.length !== bounds.length + 1) return null;
  return { bounds, counts };
}

function histogramPoint(
  name: string,
  raw: Json,
  temporality: Temporality
): HistogramPoint | null {
  const atMs = nanosToMs(raw['timeUnixNano']);
  const count = numberOf(raw['count']);
  const buckets = bucketsOf(raw);
  if (atMs === null || count === null || buckets === null) return null;
  return {
    kind: 'histogram',
    name,
    attributes: otlpAttributes(raw['attributes']),
    temporality,
    startMs: nanosToMs(raw['startTimeUnixNano']) ?? atMs,
    atMs,
    count,
    sum: numberOf(raw['sum']) ?? 0,
    ...buckets,
  };
}

function metricPoints(
  metric: unknown,
  resource: MetricAttributes,
  out: MetricPoint[]
): void {
  if (!isJson(metric) || typeof metric['name'] !== 'string') return;
  const name = metric['name'];
  if (isJson(metric['sum'])) sumPoints(name, metric['sum'], resource, out);
  else if (isJson(metric['gauge']))
    gaugePoints(name, metric['gauge'], resource, out);
  else if (isJson(metric['histogram']))
    histogramPoints(name, metric['histogram'], resource, out);
}

function resourceAttributes(resourceMetrics: unknown): MetricAttributes {
  return otlpAttributes(
    isJson(resourceMetrics) && isJson(resourceMetrics['resource'])
      ? resourceMetrics['resource']['attributes']
      : undefined
  );
}

export function metricPointsOf(document: unknown): readonly MetricPoint[] {
  const out: MetricPoint[] = [];
  for (const resourceMetrics of list(document, 'resourceMetrics')) {
    const resource = resourceAttributes(resourceMetrics);
    for (const scope of list(resourceMetrics, 'scopeMetrics'))
      for (const metric of list(scope, 'metrics'))
        metricPoints(metric, resource, out);
  }
  return out;
}

function nanos(ms: number): string {
  return `${String(Math.floor(ms))}000000`;
}

function attributesJson(attributes: MetricAttributes): readonly Json[] {
  return Object.keys(attributes)
    .sort()
    .map((key) => ({ key, value: { stringValue: attributes[key] } }));
}

function temporalityCode(temporality: Temporality): number {
  return temporality === 'delta' ? 1 : 2;
}

function metricJson(point: MetricPoint): Json {
  const attributes = attributesJson(point.attributes);
  if (point.kind === 'gauge') {
    return {
      name: point.name,
      gauge: {
        dataPoints: [
          {
            attributes,
            timeUnixNano: nanos(point.atMs),
            asDouble: point.value,
          },
        ],
      },
    };
  }
  if (point.kind === 'counter') {
    return {
      name: point.name,
      sum: {
        aggregationTemporality: temporalityCode(point.temporality),
        isMonotonic: true,
        dataPoints: [
          {
            attributes,
            startTimeUnixNano: nanos(point.startMs),
            timeUnixNano: nanos(point.atMs),
            asDouble: point.value,
          },
        ],
      },
    };
  }
  return {
    name: point.name,
    histogram: {
      aggregationTemporality: temporalityCode(point.temporality),
      dataPoints: [
        {
          attributes,
          startTimeUnixNano: nanos(point.startMs),
          timeUnixNano: nanos(point.atMs),
          count: point.count,
          sum: point.sum,
          explicitBounds: point.bounds,
          bucketCounts: point.counts,
        },
      ],
    },
  };
}

export function rollupScopeVersion(document: unknown): string | null {
  const resource = list(document, 'resourceMetrics')[0];
  const scopeMetrics = list(resource, 'scopeMetrics')[0];
  const scope = isJson(scopeMetrics) ? scopeMetrics['scope'] : undefined;
  return isJson(scope) && typeof scope['version'] === 'string'
    ? scope['version']
    : null;
}

export function metricsDocumentOf(
  points: readonly MetricPoint[],
  options: { readonly scopeVersion?: string } = {}
): Json {
  const scope: Json = {
    name: '@pkgs/observability/archive',
    ...(options.scopeVersion === undefined
      ? {}
      : { version: options.scopeVersion }),
  };
  return {
    resourceMetrics: [
      {
        resource: { attributes: [] },
        scopeMetrics: [
          {
            scope,
            metrics: points.map(metricJson),
          },
        ],
      },
    ],
  };
}

export function seriesKey(point: MetricPoint): string {
  const attributes = point.attributes;
  const pairs = Object.keys(attributes)
    .sort()
    .map((key) => `${key}=${attributes[key] ?? ''}`);
  return `${point.kind}\u0000${point.name}\u0000${pairs.join('\u0000')}`;
}
