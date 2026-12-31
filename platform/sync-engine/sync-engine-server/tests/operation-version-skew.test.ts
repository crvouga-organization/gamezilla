import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import { mutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import { readOperation } from '@platform/sync-engine-server/operation-store';
import { createOperationWorker } from '@platform/sync-engine-server/operation-worker';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import * as z from 'zod';

const at = '2026-01-01T00:00:00.000Z';
const deliver = defineMutation({
  name: 'notifyCustomer',
  execution: 'server',
  args: z.object({ to: z.string() }),
  result: z.object({ delivered: z.boolean() }),
  serializeBy: ({ to }) => to,
});
const deliverWithNote = defineMutation({
  name: 'deliverWithNote',
  execution: 'server',
  args: z.object({ to: z.string(), note: z.string() }),
  result: z.object({ delivered: z.boolean() }),
  serializeBy: ({ to }) => to,
});
type App = ReturnType<typeof createSyncApp>;
async function post(app: App, path: string, body: object): Promise<unknown> {
  const response = await app.request('http://test/' + path, {
    method: 'POST',
    headers: { 'x-sync-protocol': '4', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response.json();
}
async function upload(app: App, row: object) {
  const result = await post(app, 'mutations', { mutations: [row] });
  return z
    .object({
      verdicts: z.array(
        z.object({ mutationId: z.string(), status: z.string() })
      ),
    })
    .parse(result).verdicts;
}

function fixture() {
  const db = SqlClientImplEmulatesSqlite.open();
  const { clock, timers } = createHarnessClock({ startMs: Date.parse(at) });
  const effects: string[] = [];
  let sequence = 0;
  const createId = () => String(++sequence).padStart(6, '0');
  function release(version: 'A' | 'B') {
    const old = implementMutation(deliver, {
      execute: async (_ctx, { to }) => {
        effects.push(to);
        return { delivered: true };
      },
    });
    const added = implementMutation(deliverWithNote, {
      execute: async (_ctx, { to, note }) => {
        effects.push(to + ':' + note);
        return { delivered: true };
      },
    });
    const executors = mutationExecutorRegistry(
      version === 'A' ? [old] : [old, added]
    );
    const mutations = mutationRegistry(
      version === 'A' ? [deliver] : [deliver, deliverWithNote]
    );
    const shared = { mutations, executors, createId, now: clock.now };
    const app = createSyncApp({
      ...shared,
      resolveAuth: async () => ({
        actorId: 'alice',
        deviceId: 'phone',
        accountId: 'alice',
        isAnon: false,
      }),
      queries: {},
      getSql: () => db,
    });
    const worker = createOperationWorker({
      ...shared,
      db,
      timers,
      workerId: version,
      limit: 1,
    });
    return {
      run: async () => (await worker.runDue()).processed,
      upload: (row: object) => upload(app, row),
      read: (mutationId: string) =>
        post(app, 'query', {
          queries: [{ name: 'syncEngineOperation', params: { mutationId } }],
        }),
    };
  }
  return { db, effects, release };
}

const v4Upload = {
  id: 'm1',
  name: 'notifyCustomer',
  args: '{"to":"bob"}',
  clientId: 'phone',
  seq: 1,
  createdAt: at,
  originTraceparent: null,
};
const next = {
  ...v4Upload,
  id: 'new',
  name: 'deliverWithNote',
  args: '{"to":"bob","note":"hello"}',
  seq: 2,
  queueId: 'q',
  futureOptional: 'extra',
};

test('v4 uploads and accepted work survive A → B → A → B without erasing new commands or reordering effects', async () => {
  const { db, effects, release } = fixture();
  await db.connect();
  try {
    await reconcileSqliteSchema(db, syncEngineServerSchema);
    const a = release('A');
    expect(await a.upload(v4Upload)).toEqual([
      { mutationId: 'm1', status: 'applied' },
    ]);
    const b = release('B');
    expect(await b.upload(v4Upload)).toEqual([
      { mutationId: 'm1', status: 'applied' },
    ]);
    expect(await b.run()).toBe(1);
    expect(await b.upload(next)).toEqual([
      { mutationId: 'new', status: 'applied' },
    ]);
    const accepted = await readOperation(db, next.id);
    expect(accepted).toMatchObject({ status: 'accepted', attempts: 0 });
    const rollback = release('A');
    expect(await rollback.read(v4Upload.id)).toMatchObject({
      responses: [
        {
          status: 'ok',
          result: {
            value: { status: 'succeeded', result: { delivered: true } },
          },
        },
      ],
    });
    expect(await rollback.read(next.id)).toMatchObject({
      responses: [{ status: 'ok', result: { value: { status: 'accepted' } } }],
    });
    await rollback.upload({ ...v4Upload, id: 'later', seq: 3 });
    await rollback.upload({
      ...v4Upload,
      id: 'independent',
      seq: 4,
      args: '{"to":"carol"}',
    });
    expect(await rollback.run()).toBe(1);
    expect(await rollback.run()).toBe(0);
    expect(await readOperation(db, next.id)).toEqual(accepted);
    expect(effects).toEqual(['bob', 'carol']);
    const again = release('B');
    expect(await again.upload(next)).toEqual([
      { mutationId: 'new', status: 'applied' },
    ]);
    expect(await again.run()).toBe(1);
    expect(await again.run()).toBe(1);
    expect(await again.run()).toBe(0);
    expect(effects).toEqual(['bob', 'carol', 'bob:hello', 'bob']);
    expect(await readOperation(db, next.id)).toMatchObject({
      status: 'succeeded',
      attempts: 1,
    });
  } finally {
    await db.disconnect();
  }
});
