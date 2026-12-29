import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import {
  createTelemetryBatcher,
  TELEMETRY_SAVE_SPACING_MS,
} from '@platform/observability-archive-shared/archive-batcher';
import {
  TELEMETRY_DOCUMENT_BYTES,
  TELEMETRY_KEPT_BYTES,
} from '@platform/observability-archive-shared/archive-parts';
import { createBatchedArchiveHttp } from '@platform/observability-archive-shared/batched-archive-http';
import {
  createOtlpArchiveHttp,
  OTLP_ARCHIVE_URLS,
} from '@platform/observability-archive-shared/otlp-archive-sink';
import { writeTelemetryDocument } from '@platform/observability-archive-shared/telemetry-archive';
import { HOUR_MS } from '@platform/observability-archive-shared/telemetry-archive-keys';

const HOUR = Date.UTC(2026, 11, 28, 10);
const MINUTE_MS = 60_000;
const spansOf = (...names: string[]) => ({
  resourceSpans: names.map((name) => ({ name })),
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 60; turn++) await Promise.resolve();
}

function storageOf(kept: Map<string, unknown>) {
  const calls = { puts: 0, isFull: false };
  return {
    calls,
    storage: {
      put: async (entries: Record<string, unknown>) => {
        if (calls.isFull) throw new Error('storage is full');
        calls.puts += 1;
        for (const [key, value] of Object.entries(entries))
          kept.set(key, value);
      },
      list: async ({ prefix }: { readonly prefix: string }) =>
        new Map([...kept].filter(([key]) => key.startsWith(prefix)).sort()),
      delete: async (keys: string[]) => {
        for (const key of keys) kept.delete(key);
      },
    },
  };
}

function place() {
  const time = createHarnessClock();
  time.clock.advance(HOUR - time.clock.now());
  const objects = new ObjectStoreImplInMemory();
  const kept = new Map<string, unknown>();
  const { storage, calls } = storageOf(kept);
  const warnings: string[] = [];
  const written: string[] = [];
  const online = { batcher: true, archive: true };
  let id = 0;
  const createId = () => `doc-${String(++id)}`;
  const start = () =>
    createTelemetryBatcher({
      storage,
      now: time.clock.now,
      timers: time.timers,
      createId,
      onWarn: (message) => warnings.push(message),
      write: async (document) => {
        if (!online.archive) throw new Error('archive is down');
        written.push(
          await writeTelemetryDocument(objects, {
            environment: 'prd',
            ...document,
          })
        );
      },
    });
  const seen = { calls, kept, online, warnings, written };
  return { createId, objects, seen, start, time };
}

function world() {
  const { createId, objects, seen, start, time } = place();
  const { online } = seen;
  let batcher = start();
  const archive = createOtlpArchiveHttp({
    store: objects,
    environment: 'prd',
    now: time.clock.now,
    id: createId,
  });
  const http = createBatchedArchiveHttp({
    batcher: (request) => {
      if (!online.batcher) throw new Error('batcher is down');
      return batcher.fetch(request);
    },
    archive,
  });
  const post = (url: string, body: unknown) =>
    http.fetch(url, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const read = async (key: string): Promise<unknown> =>
    new Response((await objects.get(key))?.body).json();
  return {
    ...seen,
    send: (spans: unknown) => post(OTLP_ARCHIVE_URLS.traces, spans),
    log: (logs: unknown) => post(OTLP_ARCHIVE_URLS.logs, logs),
    flush: () => batcher.flush(),
    restart: () => {
      batcher = start();
    },
    wait: async (ms: number) => {
      await settle();
      await new Promise((resolve) => setImmediate(resolve));
      time.clock.advance(ms);
      await settle();
    },
    keys: () => objects.listKeys(),
    documents: async () => Promise.all((await objects.listKeys()).map(read)),
  };
}

test('a thousand senders in one second share one save, and each waits for it', async () => {
  const w = world();
  await w.send(spansOf('first'));
  const sent = Array.from({ length: 1000 }, (_, index) =>
    w.send(spansOf(String(index)))
  );
  await w.wait(TELEMETRY_SAVE_SPACING_MS);
  expect((await Promise.all(sent)).every(({ status }) => status === 200)).toBe(
    true
  );
  expect(w.calls.puts).toBe(2);
  await w.flush();
  expect(await w.documents()).toEqual([
    {
      resourceSpans: expect.objectContaining({ length: 1001 }),
    },
  ]);
});

test('an hour of telemetry is one document, brought up to date at every flush', async () => {
  const w = world();
  for (let minute = 0; minute < 60; minute++) {
    await w.send(spansOf(String(minute)));
    await w.flush();
    await w.wait(MINUTE_MS);
  }
  expect(await w.keys()).toEqual([
    `telemetry/prd/traces/2026/12/28/10/${String(HOUR)}-doc-1.json`,
  ]);
  expect(await w.documents()).toEqual([
    spansOf(...Array.from({ length: 60 }, (_, minute) => String(minute))),
  ]);
});

test('a minute without telemetry writes nothing', async () => {
  const w = world();
  await w.send(spansOf('only'));
  for (let minute = 0; minute < 10; minute++) {
    await w.flush();
    await w.wait(MINUTE_MS);
  }
  expect(w.written).toHaveLength(1);
});

test('the next hour begins a new document, and nothing of the past hour is kept', async () => {
  const w = world();
  await w.send(spansOf('ten'));
  await w.wait(HOUR_MS);
  await w.send(spansOf('eleven'));
  await w.flush();
  expect((await w.keys()).map((key) => key.split('/').at(-2))).toEqual([
    '10',
    '11',
  ]);
  expect(await w.documents()).toEqual([spansOf('ten'), spansOf('eleven')]);
  expect(w.kept.size).toBe(1);
});

test('traces and logs keep their own documents', async () => {
  const w = world();
  await w.send(spansOf('trace'));
  await w.log({ resourceLogs: [{ name: 'log' }] });
  await w.flush();
  expect(await w.documents()).toEqual([
    { resourceLogs: [{ name: 'log' }] },
    spansOf('trace'),
  ]);
});

test('what was acknowledged survives a restart, and is archived under the same name', async () => {
  const w = world();
  await w.send(spansOf('before'));
  await w.flush();
  await w.wait(MINUTE_MS);
  await w.send(spansOf('not archived yet'));
  w.restart();
  await w.wait(MINUTE_MS);
  await w.send(spansOf('after'));
  await w.flush();
  expect(await w.documents()).toEqual([
    spansOf('before', 'not archived yet', 'after'),
  ]);
});

test('a full document is archived at once and the next records begin another', async () => {
  const w = world();
  const large = 'x'.repeat(TELEMETRY_DOCUMENT_BYTES / 4);
  for (let index = 0; index < 5; index++) {
    await w.send(spansOf(`${String(index)}${large}`));
    await w.wait(TELEMETRY_SAVE_SPACING_MS);
  }
  expect(w.written).toHaveLength(1);
  await w.flush();
  const sizes = (await w.documents()).map(
    (document) => JSON.stringify(document).length
  );
  expect(sizes).toHaveLength(2);
  expect(Math.max(...sizes)).toBeLessThan(TELEMETRY_DOCUMENT_BYTES + 100);
});

test('while the archive is down records are kept, and arrive when it is back', async () => {
  const w = world();
  w.online.archive = false;
  expect((await w.send(spansOf('kept'))).status).toBe(200);
  await w.flush();
  expect(w.warnings).toEqual(['telemetry could not be archived']);
  w.online.archive = true;
  await w.flush();
  expect(await w.documents()).toEqual([spansOf('kept')]);
});

test('past the most it keeps, a sender writes to the archive itself', async () => {
  const w = world();
  w.online.archive = false;
  const large = 'x'.repeat(1_500_000);
  const most = Math.floor(TELEMETRY_KEPT_BYTES / large.length);
  for (let index = 0; index < most; index++) {
    await w.send(spansOf(large));
    await w.wait(TELEMETRY_SAVE_SPACING_MS);
  }
  expect(await w.keys()).toEqual([]);
  expect((await w.send(spansOf(large))).status).toBe(200);
  expect(await w.keys()).toHaveLength(1);
});

test('telemetry goes straight to the archive when it cannot be kept', async () => {
  const w = world();
  w.online.batcher = false;
  expect((await w.send(spansOf('unreachable'))).status).toBe(200);
  w.online.batcher = true;
  w.calls.isFull = true;
  expect((await w.send(spansOf('not kept'))).status).toBe(200);
  w.calls.isFull = false;
  await w.wait(TELEMETRY_SAVE_SPACING_MS);
  await w.send(spansOf('x'.repeat(2_000_000)));
  expect(await w.documents()).toHaveLength(3);
  expect(w.warnings).toEqual(['telemetry could not be kept']);
});

test('a malformed document is refused and spoils no other sender', async () => {
  const w = world();
  expect((await w.send('not json')).status).toBe(400);
  expect((await w.send({ resourceLogs: [] })).status).toBe(400);
  expect((await w.send({ resourceSpans: [] })).status).toBe(200);
  await w.flush();
  expect(await w.documents()).toEqual([]);
});
