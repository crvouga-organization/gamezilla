// @io-wall-ok timers
import { expect, spyOn, test } from 'bun:test';
import { recordRoomUsageSummary } from '@apps/api/room-usage-metrics';
import { ensureRoomTelemetry } from '@apps/api/worker-telemetry';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { assertRoomModuleName } from '@platform/room-shared/types';

function productionRoom() {
  const payloads: string[] = [];
  const hub = {
    idFromName: () => ({}),
    get: () => ({
      fetch: async (request: Request) => {
        payloads.push(await request.text());
        return new Response(null, { status: 204 });
      },
    }),
  };
  const runtime = ensureRoomTelemetry(
    {
      DEPLOYMENT_PROTECTION: 'production',
      DEPLOYMENT_ENVIRONMENT: 'prd',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_BUCKET: 'objects',
      S3_ENDPOINT: 'https://objects.example',
      S3_REGION: 'auto',
      PUBSUB_HUB: hub,
    },
    () => 'id-1',
    {
      fetch: async () => {
        throw new Error('unexpected archive request');
      },
    }
  );
  return { runtime, payloads };
}

test('production rooms release idle time immediately and export each usage delta once', async () => {
  const { runtime, payloads } = productionRoom();
  const timer = spyOn(wallTimers, 'setTimeout');
  const flush = async () => {
    const background: Promise<unknown>[] = [];
    runtime.flushWith((work) => background.push(work));
    expect(timer).not.toHaveBeenCalled();
    await Promise.all(background);
  };
  try {
    for (let index = 0; index < 70; index++) await flush();
    expect(payloads).toHaveLength(0);
    recordRoomUsageSummary({
      event: 'room.usage_summary',
      moduleName: assertRoomModuleName('sample-match'),
      trigger: 'last_detach',
      storageWrites: 3,
      storageReads: 7,
      connectionsOpened: 2,
      commandsHandled: 70,
      awakeMs: 145,
      hibernationRestores: 0,
    });
    await flush();
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toContain('room.usage.commands_handled');
    await flush();
    expect(payloads).toHaveLength(1);
  } finally {
    timer.mockRestore();
    metrics.disable();
    trace.disable();
    propagation.disable();
    context.disable();
  }
});
