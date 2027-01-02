import { expect, spyOn, test } from 'bun:test';
import { recordRoomUsageSummary } from '@apps/api/room-usage-metrics';
import {
  isDeployed,
  metricTargetsPerMinuteForEnv,
  ROOM_SERVICE_NAME,
  telemetryIsDisabled,
  traceSampleRatioForEnv,
} from '@apps/api/telemetry-config';
import {
  createAdaptiveMetricShare,
  hasOtlpMetricPoints,
  sampleAndScaleMetricPayload,
  shouldExportMetricPayload,
} from '@apps/api/telemetry-metric-sampling';
import {
  recordScheduledHeartbeat,
  telemetryEndpointOptions,
  telemetrySink,
  traceBugReportRequest,
} from '@apps/api/worker-telemetry';
import { metrics } from '@opentelemetry/api';
import { OTLP_ARCHIVE_URLS } from '@platform/observability-archive-shared/otlp-archive-sink';
import { ATTR } from '@platform/observability-shared/attributes';
import { TELEMETRY_SHARE_HEADER } from '@platform/observability-shared/telemetry-share';
import { assertRoomModuleName } from '@platform/room-shared/types';
import { SERVER_SERVICE_NAME } from '@product/infra-observability-shared/service-names';

const ARCHIVE_SETTINGS = {
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET: 'objects',
  S3_ENDPOINT: 'https://objects.example',
  S3_REGION: 'auto',
};
const http = { fetch: async () => new Response(null, { status: 500 }) };
const createId = () => 'id-1';

function createCountingHub() {
  const counts = { hubCalls: 0 };
  const hub = {
    idFromName: () => {
      counts.hubCalls += 1;
      return {};
    },
    get: () => {
      counts.hubCalls += 1;
      return { fetch: async () => new Response(null, { status: 204 }) };
    },
  };
  return { hub, counts };
}

function createCountingArchiveHttp() {
  const counts = { archivePuts: 0 };
  const archiveHttp = {
    fetch: async () => {
      counts.archivePuts += 1;
      return new Response(null, { status: 200 });
    },
  };
  return { archiveHttp, counts };
}

function encodeSumMetric(
  name: string,
  dataPoints: readonly Record<string, unknown>[]
): ArrayBuffer {
  return new TextEncoder().encode(
    JSON.stringify({
      resourceMetrics: [
        { scopeMetrics: [{ metrics: [{ name, sum: { dataPoints } }] }] },
      ],
    })
  ).buffer;
}

test('the API and the room server have distinct service names, so their telemetry stays apart', () => {
  expect(ROOM_SERVICE_NAME).not.toBe(SERVER_SERVICE_NAME);
});

test('a deployed Worker exports directly into the telemetry archive without touching PUBSUB_HUB DO', async () => {
  const { hub, counts: hubCounts } = createCountingHub();
  const { archiveHttp, counts: archiveCounts } = createCountingArchiveHttp();
  const deployed = {
    DEPLOYMENT_PROTECTION: 'production',
    DEPLOYMENT_ENVIRONMENT: 'prd',
    PUBSUB_HUB: hub,
    ...ARCHIVE_SETTINGS,
  };
  expect(isDeployed(deployed)).toBe(true);
  const sink = telemetrySink(deployed, archiveHttp, createId);
  expect(sink?.urls).toEqual(OTLP_ARCHIVE_URLS);
  const res = await sink?.http.fetch(OTLP_ARCHIVE_URLS.traces, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ resourceSpans: [{ name: 'test' }] }),
  });
  expect(res?.status).toBe(200);
  expect(archiveCounts.archivePuts).toBe(1);
  expect(hubCounts.hubCalls).toBe(0);
});

test('telemetrySink selects archive in deployed envs and local OTLP endpoint locally', () => {
  const deployed = {
    DEPLOYMENT_PROTECTION: 'production',
    DEPLOYMENT_ENVIRONMENT: 'prd',
    ...ARCHIVE_SETTINGS,
  };
  expect(
    telemetrySink(
      { ...deployed, OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318' },
      http,
      createId
    )?.urls
  ).toEqual(OTLP_ARCHIVE_URLS);
  expect(
    telemetrySink({ DEPLOYMENT_PROTECTION: 'production' }, http, createId)
  ).toBeUndefined();
  expect(
    telemetrySink(
      { OTEL_EXPORTER_OTLP_ENDPOINT: ' http://127.0.0.1:4318/ ' },
      http,
      createId
    )?.urls
  ).toEqual({
    traces: 'http://127.0.0.1:4318/v1/traces',
    logs: 'http://127.0.0.1:4318/v1/logs',
    metrics: 'http://127.0.0.1:4318/v1/metrics',
  });
  expect(
    telemetrySink({ ...ARCHIVE_SETTINGS }, http, createId)
  ).toBeUndefined();
  expect(
    telemetrySink({ ...deployed, OBSERVABILITY_ENABLED: '0' }, http, createId)
  ).toBeUndefined();
});

test('local telemetry is off without a local OTLP endpoint; deployed telemetry keeps its trail records', () => {
  expect(telemetryIsDisabled({})).toBe(true);
  expect(
    telemetryIsDisabled({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:1' })
  ).toBe(false);
  expect(telemetryIsDisabled({ DEPLOYMENT_PROTECTION: 'production' })).toBe(
    false
  );
  expect(
    telemetryIsDisabled({
      DEPLOYMENT_PROTECTION: 'production',
      OBSERVABILITY_ENABLED: '0',
    })
  ).toBe(true);
});

test('recordScheduledHeartbeat exports directly to archive without calling PUBSUB_HUB DO', async () => {
  const { hub, counts: hubCounts } = createCountingHub();
  const { archiveHttp, counts: archiveCounts } = createCountingArchiveHttp();
  const scheduled = recordScheduledHeartbeat(
    {
      DEPLOYMENT_PROTECTION: 'production',
      DEPLOYMENT_ENVIRONMENT: 'prd',
      PUBSUB_HUB: hub,
      ...ARCHIVE_SETTINGS,
    },
    archiveHttp,
    createId
  );
  expect(scheduled).toBeDefined();
  scheduled?.recordDrain?.('success');
  await scheduled?.forceFlush();
  expect(archiveCounts.archivePuts).toBe(1);
  expect(hubCounts.hubCalls).toBe(0);
});

test('traceBugReportRequest executes handler and returns response', async () => {
  const req = new Request('https://api.example/api/bug-report', {
    method: 'POST',
  });
  const ok = await traceBugReportRequest(req, async () =>
    Response.json({ id: '1' }, { status: 201 })
  );
  expect(ok.status).toBe(201);
  const err = await traceBugReportRequest(
    req,
    async () => new Response(null, { status: 503 })
  );
  expect(err.status).toBe(503);
});

test('adaptive metric budgets bound production R2 exports while keeping 100% at low traffic', () => {
  expect(traceSampleRatioForEnv({ DEPLOYMENT_PROTECTION: 'production' })).toBe(
    0.001
  );
  expect(traceSampleRatioForEnv({ DEPLOYMENT_PROTECTION: 'standard' })).toBe(1);
  expect(traceSampleRatioForEnv({})).toBe(1);
  expect(
    metricTargetsPerMinuteForEnv({ DEPLOYMENT_PROTECTION: 'production' })
  ).toEqual({ worker: 0.5, room: 0.5, browser: 0.5 });
  expect(
    metricTargetsPerMinuteForEnv({ DEPLOYMENT_PROTECTION: 'standard' })
  ).toEqual({
    worker: Number.POSITIVE_INFINITY,
    room: Number.POSITIVE_INFINITY,
    browser: Number.POSITIVE_INFINITY,
  });

  let now = 0;
  const share = createAdaptiveMetricShare({
    now: () => now,
    targetPerMinute: 0.5,
  });
  // Low traffic: stays 1.0 (100% exported, zero blind spots)
  for (let i = 0; i < 4; i += 1) expect(share.next()).toBe(1);
  now += 10 * 60_000;
  expect(share.next()).toBe(1);
  // High traffic (500 reports in 10 min vs budget of 5): scales down to 0.01
  for (let i = 0; i < 499; i += 1) share.next();
  now += 10 * 60_000;
  expect(share.next()).toBeCloseTo(0.01, 5);
});

test('sampleAndScaleMetricPayload scales sampled routine counts by 1/p and strips routine points on unsampled critical exports', () => {
  const mixed = encodeSumMetric('http.server.request.count', [
    {
      asInt: '3',
      attributes: [
        { key: 'app.http.status_class', value: { stringValue: '2xx' } },
      ],
    },
    {
      asInt: '1',
      attributes: [
        { key: 'app.http.status_class', value: { stringValue: '5xx' } },
      ],
    },
  ]);

  const unsampled = sampleAndScaleMetricPayload(mixed, 0.1, () => 0.99);
  expect(unsampled.export).toBe(true);
  if (unsampled.export) {
    const parsed = JSON.parse(new TextDecoder().decode(unsampled.body));
    const pts =
      parsed.resourceMetrics[0].scopeMetrics[0].metrics[0].sum.dataPoints;
    expect(pts).toHaveLength(1);
    expect(pts[0].asInt).toBe('1');
    expect(pts[0].attributes[0].value.stringValue).toBe('5xx');
  }

  const sampled = sampleAndScaleMetricPayload(mixed, 0.1, () => 0.05);
  expect(sampled.export).toBe(true);
  if (sampled.export) {
    const parsed = JSON.parse(new TextDecoder().decode(sampled.body));
    const pts =
      parsed.resourceMetrics[0].scopeMetrics[0].metrics[0].sum.dataPoints;
    expect(pts).toHaveLength(2);
    expect(pts[0].asInt).toBe('30');
    expect(pts[1].asInt).toBe('1');
  }
});

test('shouldExportMetricPayload skips empty payloads, samples routine payloads, and keeps critical failures', () => {
  const empty = encodeSumMetric('x', []);
  expect(hasOtlpMetricPoints(empty)).toBe(false);
  expect(shouldExportMetricPayload(empty, 1, () => 0)).toBe(false);

  const routine = encodeSumMetric('http.server.request.count', [
    {
      asInt: 1,
      attributes: [
        { key: 'app.http.status_class', value: { stringValue: '2xx' } },
      ],
    },
  ]);
  expect(hasOtlpMetricPoints(routine)).toBe(true);
  expect(shouldExportMetricPayload(routine, 0.01, () => 0.5)).toBe(false);
  expect(shouldExportMetricPayload(routine, 0.01, () => 0.005)).toBe(true);
  expect(shouldExportMetricPayload(routine, 1, () => 0.99)).toBe(true);

  const fiveXx = encodeSumMetric('http.server.request.count', [
    {
      asInt: 1,
      attributes: [
        { key: 'app.http.status_class', value: { stringValue: '5xx' } },
      ],
    },
  ]);
  expect(shouldExportMetricPayload(fiveXx, 0.01, () => 0.99)).toBe(true);

  const bugReport = encodeSumMetric('bug_report.sends', [{ asInt: 1 }]);
  expect(shouldExportMetricPayload(bugReport, 0.01, () => 0.99)).toBe(true);
});

test('ingestBrowserMetrics exports directly to archive with x-telemetry-share and zero PUBSUB_HUB DO calls', async () => {
  const { hub, counts: hubCounts } = createCountingHub();
  const { archiveHttp, counts: archiveCounts } = createCountingArchiveHttp();
  const env = {
    DEPLOYMENT_PROTECTION: 'production',
    DEPLOYMENT_ENVIRONMENT: 'prd',
    ...ARCHIVE_SETTINGS,
    PUBSUB_HUB: hub,
  };
  const { ingestBrowserMetrics } = telemetryEndpointOptions(
    env,
    archiveHttp,
    createId,
    () => 0
  );
  const emptyRes = await ingestBrowserMetrics?.(encodeSumMetric('x', []));
  expect(emptyRes?.status).toBe(204);
  expect(archiveCounts.archivePuts).toBe(0);

  const nonEmpty = encodeSumMetric('x', [{ asInt: 1 }]);
  const okRes = await ingestBrowserMetrics?.(nonEmpty);
  expect(okRes?.status).toBe(204);
  expect(okRes?.headers.get(TELEMETRY_SHARE_HEADER)).toBe('1');
  expect(archiveCounts.archivePuts).toBe(1);
  expect(hubCounts.hubCalls).toBe(0);
});

type RecordedCounter = {
  readonly name: string;
  readonly value: number;
  readonly attributes: Readonly<Record<string, unknown>> | undefined;
  readonly unit: string | undefined;
};

function withRecordingMeter(run: (recorded: RecordedCounter[]) => void): void {
  const recorded: RecordedCounter[] = [];
  const base = metrics.getMeter('recording-fallback');
  const meter: typeof base = {
    createCounter: (name, options) => ({
      add: (value, attributes) => {
        recorded.push({ name, value, attributes, unit: options?.unit });
      },
    }),
    createGauge: base.createGauge.bind(base),
    createHistogram: base.createHistogram.bind(base),
    createUpDownCounter: base.createUpDownCounter.bind(base),
    createObservableGauge: base.createObservableGauge.bind(base),
    createObservableCounter: base.createObservableCounter.bind(base),
    createObservableUpDownCounter:
      base.createObservableUpDownCounter.bind(base),
    addBatchObservableCallback: base.addBatchObservableCallback.bind(base),
    removeBatchObservableCallback:
      base.removeBatchObservableCallback.bind(base),
  };
  const spy = spyOn(metrics, 'getMeter').mockReturnValue(meter);
  try {
    run(recorded);
  } finally {
    spy.mockRestore();
  }
}

test('recordRoomUsageSummary emits non-PII counters by moduleName and skips zeros', () => {
  withRecordingMeter((recorded) => {
    recordRoomUsageSummary({
      event: 'room.usage_summary',
      moduleName: assertRoomModuleName('chess-match'),
      trigger: 'last_detach',
      storageWrites: 3,
      storageReads: 7,
      connectionsOpened: 2,
      commandsHandled: 8,
      awakeMs: 145,
      hibernationRestores: 0,
    });
    expect(recorded).toEqual([
      {
        name: 'room.usage.storage_writes',
        value: 3,
        attributes: { [ATTR.APP_ROOM_MODULE]: 'chess-match' },
        unit: '{write}',
      },
      {
        name: 'room.usage.storage_reads',
        value: 7,
        attributes: { [ATTR.APP_ROOM_MODULE]: 'chess-match' },
        unit: '{read}',
      },
      {
        name: 'room.usage.connections_opened',
        value: 2,
        attributes: { [ATTR.APP_ROOM_MODULE]: 'chess-match' },
        unit: '{connection}',
      },
      {
        name: 'room.usage.commands_handled',
        value: 8,
        attributes: { [ATTR.APP_ROOM_MODULE]: 'chess-match' },
        unit: '{command}',
      },
      {
        name: 'room.usage.awake_ms',
        value: 145,
        attributes: { [ATTR.APP_ROOM_MODULE]: 'chess-match' },
        unit: 'ms',
      },
    ]);
  });
});

test('recordRoomUsageSummary rejects negative counters and emits non-zero restores', () => {
  withRecordingMeter((recorded) => {
    const base = {
      event: 'room.usage_summary' as const,
      moduleName: assertRoomModuleName('space'),
      trigger: 'forgotten' as const,
      storageWrites: 0,
      storageReads: 0,
      connectionsOpened: 0,
      commandsHandled: 0,
      hibernationRestores: 1,
    };
    expect(() => recordRoomUsageSummary({ ...base, awakeMs: -1 })).toThrow();
    expect(() => recordRoomUsageSummary({ ...base, awakeMs: 0 })).not.toThrow();
    expect(recorded).toEqual([
      {
        name: 'room.usage.hibernation_restores',
        value: 1,
        attributes: { [ATTR.APP_ROOM_MODULE]: 'space' },
        unit: '{restore}',
      },
    ]);
  });
});
