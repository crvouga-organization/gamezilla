import { expect, spyOn, test } from 'bun:test';
import { recordRoomUsageSummary } from '@apps/api/room-usage-metrics';
import {
  deployedMetricsAggregate,
  isDeployed,
  ROOM_SERVICE_NAME,
  telemetryIsDisabled,
  traceSampleRatioForEnv,
} from '@apps/api/telemetry-config';
import {
  telemetryEndpointOptions,
  telemetrySink,
  traceBugReportRequest,
} from '@apps/api/worker-telemetry';
import { metrics } from '@opentelemetry/api';
import { OTLP_ARCHIVE_URLS } from '@platform/observability-archive-shared/otlp-archive-sink';
import { ATTR } from '@platform/observability-shared/attributes';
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

test('the API and the room server have distinct service names, so their telemetry stays apart', () => {
  expect(ROOM_SERVICE_NAME).not.toBe(SERVER_SERVICE_NAME);
});

test('a deployed Worker exports into the telemetry archive and a local one to the local OTLP endpoint', () => {
  const deployed = {
    DEPLOYMENT_PROTECTION: 'production',
    DEPLOYMENT_ENVIRONMENT: 'prd',
    ...ARCHIVE_SETTINGS,
  };
  expect(isDeployed(deployed)).toBe(true);
  expect(telemetrySink(deployed, http, createId)?.urls).toEqual(
    OTLP_ARCHIVE_URLS
  );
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

test('deployedMetricsAggregate requires deployment, the telemetry archive, and PUBSUB_HUB binding', () => {
  const hub = {
    idFromName: () => ({}),
    get: () => ({ fetch: async () => new Response(null, { status: 204 }) }),
  };
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    })
  ).toBe(hub);
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: '',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
  expect(
    deployedMetricsAggregate({
      DEPLOYMENT_PROTECTION: 'production',
      OBSERVABILITY_ENABLED: '0',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    })
  ).toBeUndefined();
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

test('traceSampleRatioForEnv samples 0.1% in production and 100% elsewhere', () => {
  expect(traceSampleRatioForEnv({ DEPLOYMENT_PROTECTION: 'production' })).toBe(
    0.001
  );
  expect(traceSampleRatioForEnv({ DEPLOYMENT_PROTECTION: 'standard' })).toBe(1);
  expect(traceSampleRatioForEnv({})).toBe(1);
});

test('ingestBrowserMetrics skips DO fetch when there are zero metric points and pins enam placement', async () => {
  let fetches = 0;
  const getOptions: ({ readonly locationHint?: string } | undefined)[] = [];
  const hub = {
    idFromName: () => ({}),
    get: (_id: object, options?: { readonly locationHint?: string }) => {
      getOptions.push(options);
      return {
        fetch: async () => {
          fetches += 1;
          return new Response(null, { status: 204 });
        },
      };
    },
  };
  const { ingestBrowserMetrics } = telemetryEndpointOptions(
    {
      DEPLOYMENT_PROTECTION: 'production',
      ...ARCHIVE_SETTINGS,
      PUBSUB_HUB: hub,
    },
    http,
    createId
  );
  expect(ingestBrowserMetrics).toBeDefined();
  const encoder = new TextEncoder();
  const emptyPayload = encoder.encode(
    JSON.stringify({
      resourceMetrics: [
        {
          scopeMetrics: [{ metrics: [{ name: 'x', sum: { dataPoints: [] } }] }],
        },
      ],
    })
  ).buffer;
  const emptyRes = await ingestBrowserMetrics?.(emptyPayload);
  expect(emptyRes?.status).toBe(204);
  expect(fetches).toBe(0);

  const nonEmptyPayload = encoder.encode(
    JSON.stringify({
      resourceMetrics: [
        {
          scopeMetrics: [
            { metrics: [{ name: 'x', sum: { dataPoints: [{ asInt: 1 }] } }] },
          ],
        },
      ],
    })
  ).buffer;
  const nonEmptyRes = await ingestBrowserMetrics?.(nonEmptyPayload);
  expect(nonEmptyRes?.status).toBe(204);
  expect(fetches).toBe(1);
  expect(getOptions).toEqual([{ locationHint: 'enam' }]);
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
