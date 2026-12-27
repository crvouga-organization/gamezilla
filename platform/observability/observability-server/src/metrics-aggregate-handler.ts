import type { Clock, Timers } from '@platform/clock-shared/types';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createDeltaJsonMetricExporter } from '@platform/observability-runtime-shared/worker-exporters';
import {
  createTelemetryShareMeter,
  TELEMETRY_SHARE_HEADER,
} from '@platform/observability-shared/telemetry-share';
import {
  aggregateStateEntries,
  buildAggregateOtlpExport,
  postAggregateOtlpExport,
  readStoredAggregateState,
  type WarnLogger,
} from './metrics-aggregate-export';
import {
  type AggregateState,
  ingestOtlpMetricsPayload,
  MAX_AGGREGATE_SERIES,
  type PageHighWaters,
  payloadPageIds,
} from './metrics-aggregate-fold';
import {
  createAggregateCommits,
  loadPageMarks,
  type MetricsAggregateStorage,
  prunePageMarks,
} from './metrics-aggregate-pages';

export type { MetricsAggregateStorage };

export const METRICS_AGGREGATE_NAME = 'metrics-aggregate';
export const METRICS_INGEST_PATH = '/__metrics/ingest';
export const METRICS_PAGE_INGEST_PATH = `${METRICS_INGEST_PATH}?from=page`;
export const METRICS_FLUSH_PATH = '/__metrics/flush';

const STATE_STORAGE_KEY = 'metrics:state:v1';

export type MetricsAggregateFetcher = (request: Request) => Promise<Response>;

export type MetricsAggregatorConfig = {
  readonly storage: MetricsAggregateStorage;
  readonly defaultServiceName: string;
  readonly environment: string;
  readonly metricsUrl: string | undefined;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly http: HttpClient;
  readonly onWarn?: WarnLogger;
};

type StateBox = {
  state: AggregateState | undefined;
  hydration: Promise<AggregateState> | undefined;
  droppedPoints: number;
};

export function sendMetricsAggregateRequest(
  fetchStub: MetricsAggregateFetcher,
  path: string,
  body: ArrayBuffer | null
): Promise<Response> {
  return fetchStub(
    new Request(`https://metrics-aggregate${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      ...(body === null ? {} : { body }),
    })
  );
}

export function createAggregateMetricExporter(
  fetchStub: MetricsAggregateFetcher
) {
  return createDeltaJsonMetricExporter((body) =>
    sendMetricsAggregateRequest(fetchStub, METRICS_INGEST_PATH, body)
  );
}

export async function flushMetricsAggregateTarget(input: {
  readonly fetchStub: MetricsAggregateFetcher;
  readonly onWarn?: WarnLogger;
}): Promise<void> {
  try {
    const response = await sendMetricsAggregateRequest(
      input.fetchStub,
      METRICS_FLUSH_PATH,
      null
    );
    await response.body?.cancel();
    if (!response.ok) {
      input.onWarn?.('metrics aggregate flush rejected', {
        status: response.status,
      });
    }
  } catch (error: unknown) {
    input.onWarn?.('metrics aggregate flush failed', { error });
  }
}

function loadAggregateState(
  box: StateBox,
  storage: MetricsAggregateStorage,
  clock: Clock
): Promise<AggregateState> {
  if (box.state !== undefined) return Promise.resolve(box.state);
  box.hydration ??= readStoredAggregateState(
    (key) => storage.get(key),
    STATE_STORAGE_KEY,
    clock.now()
  )
    .then((loaded) => {
      box.state = loaded;
      return loaded;
    })
    .finally(() => {
      box.hydration = undefined;
    });
  return box.hydration;
}

async function handleIngestRequest(input: {
  readonly request: Request;
  readonly box: StateBox;
  readonly highWater: PageHighWaters;
  readonly config: MetricsAggregatorConfig;
  readonly commit: (pageIds: readonly string[]) => Promise<void>;
  readonly shareOfPages: () => number;
}): Promise<Response> {
  let payload: unknown;
  try {
    payload = await input.request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const loaded = await loadAggregateState(
    input.box,
    input.config.storage,
    input.config.clock
  );
  const pageIds = payloadPageIds(payload);
  await loadPageMarks(input.config.storage, input.highWater, pageIds);
  const nowMs = input.config.clock.now();
  const { droppedPoints } = ingestOtlpMetricsPayload({
    state: loaded,
    highWater: input.highWater,
    payload,
    nowMs,
    defaultServiceName: input.config.defaultServiceName,
  });
  input.box.droppedPoints += droppedPoints;
  await input.commit(pageIds);
  if (new URL(input.request.url).searchParams.get('from') === 'page')
    return new Response(null, {
      status: 204,
      headers: { [TELEMETRY_SHARE_HEADER]: String(input.shareOfPages()) },
    });
  return new Response(null, { status: 204 });
}

async function handleFlushRequest(
  box: StateBox,
  highWater: PageHighWaters,
  config: MetricsAggregatorConfig
): Promise<Response> {
  const loaded = await loadAggregateState(box, config.storage, config.clock);
  if (box.droppedPoints > 0) {
    config.onWarn?.('metrics aggregate series limit reached', {
      droppedPoints: box.droppedPoints,
      limit: MAX_AGGREGATE_SERIES,
    });
    box.droppedPoints = 0;
  }
  const outgoing = buildAggregateOtlpExport({
    state: loaded,
    environment: config.environment,
    nowMs: config.clock.now(),
  });
  const url = config.metricsUrl;
  let ok = true;
  if (url !== undefined && outgoing.resourceMetrics.length > 0) {
    ok = await postAggregateOtlpExport({
      url,
      timers: config.timers,
      http: config.http,
      body: JSON.stringify(outgoing),
      ...(config.onWarn === undefined ? {} : { onWarn: config.onWarn }),
    });
  }
  await prunePageMarks(config.storage, highWater, config.clock.now());
  return new Response(null, { status: ok ? 204 : 502 });
}

export function createMetricsAggregator(config: MetricsAggregatorConfig) {
  const highWater: PageHighWaters = new Map();
  const box: StateBox = {
    state: undefined,
    hydration: undefined,
    droppedPoints: 0,
  };
  const share = createTelemetryShareMeter(config.clock.now);
  const commit = createAggregateCommits({
    storage: config.storage,
    clock: config.clock,
    timers: config.timers,
    highWater,
    stateEntries: () =>
      box.state === undefined
        ? {}
        : aggregateStateEntries(box.state, STATE_STORAGE_KEY),
  });
  return {
    async fetch(request: Request): Promise<Response> {
      const path = new URL(request.url).pathname;
      if (path === METRICS_INGEST_PATH && request.method === 'POST') {
        return handleIngestRequest({
          request,
          box,
          highWater,
          config,
          commit,
          shareOfPages: share.report,
        });
      }
      if (path === METRICS_FLUSH_PATH && request.method === 'POST') {
        return handleFlushRequest(box, highWater, config);
      }
      return new Response(null, { status: 404 });
    },
  };
}
