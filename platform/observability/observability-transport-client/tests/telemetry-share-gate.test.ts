import { expect, test } from 'bun:test';
import { SeverityNumber } from '@opentelemetry/api-logs';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type {
  LogRecordExporter,
  ReadableLogRecord,
} from '@opentelemetry/sdk-logs';
import type { PushMetricExporter } from '@opentelemetry/sdk-metrics';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  parseTelemetryShare,
  TELEMETRY_SHARE_HEADER,
} from '@platform/observability-shared/telemetry-share';
import { createTelemetryShareGate } from '@platform/observability-transport-client/telemetry-share-gate';

const IDLE = { forceFlush: async () => {}, shutdown: async () => {} };
const SHARE_HEADER = {
  header: TELEMETRY_SHARE_HEADER,
  parse: parseTelemetryShare,
};
const DAY_MS = 86_400_000;

function logRecord(
  body: string,
  severityNumber: SeverityNumber
): ReadableLogRecord {
  return {
    hrTime: [0, 0],
    hrTimeObserved: [0, 0],
    body,
    severityNumber,
    resource: resourceFromAttributes({}),
    instrumentationScope: { name: 'test' },
    attributes: {},
    droppedAttributesCount: 0,
  };
}

function world() {
  const store = new ObjectStoreImplInMemory();
  let now = 0;
  const openPage = (roll: number) => {
    const sent: unknown[] = [];
    const gate = createTelemetryShareGate({
      ...SHARE_HEADER,
      store,
      now: () => now,
      roll,
    });
    const metrics: PushMetricExporter = {
      ...IDLE,
      export: (data, done) => {
        sent.push(data);
        done({ code: 0 });
      },
    };
    const logs: LogRecordExporter = {
      ...IDLE,
      export: (records, done) => {
        sent.push(...records.map(({ body }) => body));
        done({ code: 0 });
      },
    };
    return {
      sent,
      hear: async (share: string) => {
        await gate
          .http({
            fetch: async (_input: RequestInfo | URL) =>
              new Response(null, {
                headers: { [TELEMETRY_SHARE_HEADER]: share },
              }),
          })
          .fetch('https://app.example/metrics');
        for (let turn = 0; turn < 30; turn++) await Promise.resolve();
      },
      report: () =>
        new Promise((done) =>
          gate
            .metrics(metrics)
            .export(
              { resource: resourceFromAttributes({}), scopeMetrics: [] },
              done
            )
        ),
      log: (body: string, severityNumber: SeverityNumber) =>
        new Promise((done) =>
          gate.logs(logs).export([logRecord(body, severityNumber)], done)
        ),
    };
  };
  return {
    openPage,
    wait: (ms: number) => {
      now += ms;
    },
  };
}

test('a page outside the share the server asked for reports only its problems', async () => {
  const w = world();
  const first = w.openPage(0.9);
  await first.report();
  expect(first.sent).toHaveLength(1);
  await first.hear('0.5');

  const outside = w.openPage(0.9);
  await outside.report();
  await outside.log('paint', SeverityNumber.INFO);
  await outside.log('crash', SeverityNumber.ERROR);
  expect(outside.sent).toEqual(['crash']);

  const inside = w.openPage(0.4);
  await inside.report();
  expect(inside.sent).toHaveLength(1);
});

test('an old share is forgotten and a senseless one is ignored', async () => {
  const w = world();
  await w.openPage(0).hear('0.1');
  await w.openPage(0).hear('0');
  const outside = w.openPage(0.5);
  await outside.report();
  expect(outside.sent).toHaveLength(0);
  w.wait(30 * DAY_MS);
  const later = w.openPage(0.5);
  await later.report();
  expect(later.sent).toHaveLength(1);
});
