import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  createTelemetryBatcher,
  TELEMETRY_BATCH_GATHER_MS,
  TELEMETRY_BATCH_SPACING_MS,
} from '@platform/observability-archive-shared/archive-batcher';
import {
  type BatchUrgency,
  createBatchedArchiveHttp,
} from '@platform/observability-archive-shared/batched-archive-http';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 60; turn++) await Promise.resolve();
}

function world() {
  const time = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  let id = 0;
  let online = true;
  let archiveOnline = true;
  const direct = createOtlpArchiveHttp({
    store,
    environment: 'prd',
    now: time.clock.now,
    id: () => `doc-${String(++id)}`,
  });
  const archive = {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) =>
      archiveOnline
        ? direct.fetch(input, init)
        : new Response(null, { status: 503 }),
  };
  const batcher = createTelemetryBatcher({
    archive,
    now: time.clock.now,
    timers: time.timers,
  });
  const send = (spans: unknown, urgency: BatchUrgency = 'spaced') =>
    createBatchedArchiveHttp({
      batcher: (request) => {
        if (!online) throw new Error('batcher is down');
        return batcher.fetch(request);
      },
      archive,
      urgency,
    }).fetch(OTLP_ARCHIVE_URLS.traces, {
      method: 'POST',
      body: typeof spans === 'string' ? spans : JSON.stringify(spans),
    });
  return {
    send,
    wait: async (ms: number) => {
      await settle();
      await new Promise((resolve) => setImmediate(resolve));
      time.clock.advance(ms);
      await settle();
    },
    documents: async () =>
      Promise.all(
        (await store.listKeys()).map(async (key) =>
          new Response((await store.get(key))?.body).json()
        )
      ),
    goOffline: () => {
      online = false;
    },
    breakArchive: () => {
      archiveOnline = false;
    },
  };
}

const spansOf = (name: string) => ({ resourceSpans: [{ name }] });

test('a thousand senders in one second share one archive object', async () => {
  const w = world();
  const sent = Array.from({ length: 1000 }, (_, index) =>
    w.send(spansOf(String(index)))
  );
  await w.wait(TELEMETRY_BATCH_GATHER_MS);
  expect((await Promise.all(sent)).every(({ status }) => status === 200)).toBe(
    true
  );
  const documents = await w.documents();
  expect(documents).toHaveLength(1);
  expect(documents[0]).toMatchObject({
    resourceSpans: expect.objectContaining({ length: 1000 }),
  });
});

test('writes are spaced, and a prompt record does not wait for the space', async () => {
  const w = world();
  const first = w.send(spansOf('first'));
  await w.wait(TELEMETRY_BATCH_GATHER_MS);
  await first;
  const second = w.send(spansOf('second'));
  await w.wait(TELEMETRY_BATCH_GATHER_MS);
  expect(await w.documents()).toHaveLength(1);
  const prompt = w.send(spansOf('prompt'), 'prompt');
  await w.wait(TELEMETRY_BATCH_GATHER_MS);
  await Promise.all([second, prompt]);
  expect(await w.documents()).toHaveLength(2);
  const last = w.send(spansOf('last'));
  await w.wait(TELEMETRY_BATCH_SPACING_MS);
  await last;
  expect(await w.documents()).toHaveLength(3);
});

test('telemetry goes straight to the archive when the batcher is down', async () => {
  const w = world();
  w.goOffline();
  expect((await w.send(spansOf('kept'))).status).toBe(200);
  expect(await w.documents()).toEqual([spansOf('kept')]);
});

test('a sender is told when its records were not stored', async () => {
  const w = world();
  w.breakArchive();
  const sent = w.send(spansOf('lost'));
  await w.wait(TELEMETRY_BATCH_GATHER_MS);
  expect((await sent).status).toBe(503);
});

test('a malformed document is refused and spoils no other sender', async () => {
  const w = world();
  expect((await w.send('not json')).status).toBe(400);
  expect((await w.send({ resourceLogs: [] })).status).toBe(400);
  expect((await w.send({ resourceSpans: [] })).status).toBe(200);
  expect(await w.documents()).toEqual([]);
});
