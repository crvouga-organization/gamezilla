import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import { otlpAuthorization } from '@pkgs/observability-root-shared-ts/otlp-auth';
import {
  AGGREGATE_INSTANCE_ID,
  type AggregatedGaugeSeries,
  type AggregatedHistogramSeries,
  type AggregatedSeries,
  type AggregatedSumSeries,
  type AggregateState,
  isFiniteNumberArray,
  isRecord,
  type JsonRecord,
  nanoString,
} from './metrics-aggregate-fold';

export const AGGREGATE_SERIES_PER_STORED_VALUE = 512;
const MAX_STORED_CHUNKS = 1024;
const GAUGE_STALE_MS = 600_000;
const FLUSH_TIMEOUT_MS = 8_000;

export type WarnLogger = (
  message: string,
  details: Readonly<Record<string, unknown>>
) => void;

export type AggregateOtlpExport = {
  readonly resourceMetrics: readonly JsonRecord[];
};

export function createEmptyAggregateState(nowMs: number): AggregateState {
  return {
    startTimeUnixNano: nanoString(nowMs),
    series: {},
  };
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    isRecord(value) &&
    Object.values(value).every((item) => typeof item === 'string')
  );
}

function validSeriesMeta(entry: JsonRecord): boolean {
  return (
    typeof entry['serviceName'] === 'string' &&
    typeof entry['name'] === 'string' &&
    isStringRecord(entry['attributes'])
  );
}

function validGauge(entry: JsonRecord): boolean {
  return (
    typeof entry['value'] === 'number' &&
    typeof entry['updatedAtMs'] === 'number'
  );
}

function validHistogram(entry: JsonRecord): boolean {
  const bounds = entry['explicitBounds'];
  const buckets = entry['bucketCounts'];
  return (
    isFiniteNumberArray(bounds) &&
    isFiniteNumberArray(buckets) &&
    buckets.length === bounds.length + 1 &&
    typeof entry['count'] === 'number' &&
    typeof entry['sum'] === 'number'
  );
}

function validStoredSeries(entry: unknown): entry is AggregatedSeries {
  if (!isRecord(entry) || !validSeriesMeta(entry)) return false;
  if (entry['kind'] === 'sum') return typeof entry['value'] === 'number';
  if (entry['kind'] === 'gauge') return validGauge(entry);
  if (entry['kind'] === 'histogram') return validHistogram(entry);
  return false;
}

export function parseStoredAggregateState(
  raw: unknown,
  nowMs: number
): AggregateState {
  if (!isRecord(raw)) return createEmptyAggregateState(nowMs);
  const start = raw['startTimeUnixNano'];
  const rawSeries = raw['series'];
  if (typeof start !== 'string' || !/^\d+$/.test(start) || !isRecord(rawSeries))
    return createEmptyAggregateState(nowMs);
  const series: Record<string, AggregatedSeries> = {};
  for (const [key, entry] of Object.entries(rawSeries)) {
    if (validStoredSeries(entry)) series[key] = entry;
  }
  return { startTimeUnixNano: start, series };
}

function chunkKey(key: string, index: number): string {
  return `${key}:${String(index)}`;
}

export function aggregateStateEntries(
  state: AggregateState,
  key: string
): Record<string, unknown> {
  const all = Object.entries(state.series);
  const chunks = Math.max(
    1,
    Math.ceil(all.length / AGGREGATE_SERIES_PER_STORED_VALUE)
  );
  const seriesOf = (index: number) =>
    Object.fromEntries(
      all.slice(
        index * AGGREGATE_SERIES_PER_STORED_VALUE,
        (index + 1) * AGGREGATE_SERIES_PER_STORED_VALUE
      )
    );
  const entries: Record<string, unknown> = {
    [key]: {
      startTimeUnixNano: state.startTimeUnixNano,
      chunks,
      series: seriesOf(0),
    },
  };
  for (let index = 1; index < chunks; index++)
    entries[chunkKey(key, index)] = { series: seriesOf(index) };
  return entries;
}

export async function readStoredAggregateState(
  get: (key: string) => Promise<unknown>,
  key: string,
  nowMs: number
): Promise<AggregateState> {
  const first = await get(key);
  const chunks = isRecord(first) ? Number(first['chunks'] ?? 1) : 1;
  if (!isRecord(first) || !Number.isSafeInteger(chunks) || !(chunks > 1))
    return parseStoredAggregateState(first, nowMs);
  const extraChunks = chunks - 1;
  assert.inRange(
    extraChunks,
    1,
    MAX_STORED_CHUNKS,
    'stored aggregate chunk count must be within bounds'
  );
  const rest = await Promise.all(
    Array.from({ length: extraChunks }, (_, i) => get(chunkKey(key, i + 1)))
  );
  const series: Record<string, unknown> = {};
  for (const chunk of [first, ...rest]) {
    if (!isRecord(chunk) || !isRecord(chunk['series'])) continue;
    for (const [entryKey, entryValue] of Object.entries(chunk['series'])) {
      series[entryKey] = entryValue;
    }
  }
  return parseStoredAggregateState({ ...first, series }, nowMs);
}

function toOtlpAttributes(attributes: Readonly<Record<string, string>>) {
  return Object.entries(attributes).map(([key, value]) => ({
    key,
    value: { stringValue: value },
  }));
}

function serializeSum(
  entry: AggregatedSumSeries,
  startNano: string,
  timeNano: string
): JsonRecord {
  return {
    name: entry.name,
    description: entry.description,
    unit: entry.unit,
    sum: {
      aggregationTemporality: 2,
      isMonotonic: true,
      dataPoints: [
        {
          attributes: toOtlpAttributes(entry.attributes),
          startTimeUnixNano: startNano,
          timeUnixNano: timeNano,
          asDouble: entry.value,
        },
      ],
    },
  };
}

function serializeHistogram(
  entry: AggregatedHistogramSeries,
  startNano: string,
  timeNano: string
): JsonRecord {
  return {
    name: entry.name,
    description: entry.description,
    unit: entry.unit,
    histogram: {
      aggregationTemporality: 2,
      dataPoints: [
        {
          attributes: toOtlpAttributes(entry.attributes),
          startTimeUnixNano: startNano,
          timeUnixNano: timeNano,
          count: entry.count,
          sum: entry.sum,
          explicitBounds: entry.explicitBounds,
          bucketCounts: entry.bucketCounts,
        },
      ],
    },
  };
}

function serializeGauge(
  entry: AggregatedGaugeSeries,
  timeNano: string
): JsonRecord {
  return {
    name: entry.name,
    description: entry.description,
    unit: entry.unit,
    gauge: {
      dataPoints: [
        {
          attributes: toOtlpAttributes(entry.attributes),
          timeUnixNano: timeNano,
          asDouble: entry.value,
        },
      ],
    },
  };
}

function serializeSeriesEntry(
  entry: AggregatedSeries,
  startNano: string,
  timeNano: string
): JsonRecord {
  if (entry.kind === 'sum') return serializeSum(entry, startNano, timeNano);
  if (entry.kind === 'histogram')
    return serializeHistogram(entry, startNano, timeNano);
  return serializeGauge(entry, timeNano);
}

export function buildAggregateOtlpExport(input: {
  readonly state: AggregateState;
  readonly environment: string;
  readonly nowMs: number;
}): AggregateOtlpExport {
  const { state, environment, nowMs } = input;
  const timeNano = nanoString(nowMs);
  const byService = new Map<string, JsonRecord[]>();
  for (const [key, entry] of Object.entries(state.series)) {
    if (entry.kind === 'gauge' && nowMs - entry.updatedAtMs > GAUGE_STALE_MS) {
      Reflect.deleteProperty(state.series, key);
      continue;
    }
    const list = byService.get(entry.serviceName) ?? [];
    list.push(serializeSeriesEntry(entry, state.startTimeUnixNano, timeNano));
    byService.set(entry.serviceName, list);
  }
  const resourceMetrics = [...byService.entries()].map(
    ([serviceName, metrics]) => ({
      resource: {
        attributes: toOtlpAttributes({
          [ATTR.SERVICE_NAME]: serviceName,
          [ATTR.SERVICE_INSTANCE_ID]: AGGREGATE_INSTANCE_ID,
          [ATTR.DEPLOYMENT_ENVIRONMENT_NAME]: environment,
        }),
      },
      scopeMetrics: [{ scope: { name: '@pkgs/observability' }, metrics }],
    })
  );
  return { resourceMetrics };
}

export async function postAggregateOtlpExport(input: {
  readonly url: string;
  readonly collectorUser: string | undefined;
  readonly collectorToken: string | undefined;
  readonly timers: Timers;
  readonly http: HttpClient;
  readonly body: string;
  readonly onWarn?: WarnLogger;
}): Promise<boolean> {
  const authorization = otlpAuthorization({
    user: input.collectorUser,
    token: input.collectorToken,
  });
  const deadlineFetch = createDeadlineFetch({
    fetch: input.http.fetch,
    timers: input.timers,
    timeoutMs: FLUSH_TIMEOUT_MS,
  });
  try {
    const response = await deadlineFetch(input.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: input.body,
    });
    await response.body?.cancel();
    return response.ok;
  } catch (error: unknown) {
    input.onWarn?.('metrics aggregate collector request failed', { error });
    return false;
  }
}
