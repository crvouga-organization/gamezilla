import { afterEach, expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  type MutationRequestItem,
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
  WITHDRAWAL_PATH,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const now = 1_790_000_000_000;
const actor = {
  actorId: 'alice',
  deviceId: 'alice-phone',
  accountId: 'alice',
  isAnon: false,
};
const body: MutationRequestItem = {
  id: 'first',
  queueId: 'first',
  seq: 1,
  name: 'retract',
  args: JSON.stringify({ target: 'open' }),
  clientId: actor.deviceId,
  createdAt: new Date(now).toISOString(),
  originTraceparent: null,
};
const opened: SqlClientImplEmulatesSqlite[] = [];
afterEach(async () => {
  for (const db of opened.splice(0)) await db.disconnect();
});

function commands(runs: string[]) {
  const retract = defineMutation({
    name: body.name,
    args: z.strictObject({ target: z.string() }),
    requiresOnline: true,
    pendingUx: 'pending',
    withdrawal: true,
    async run({ env }, { target }) {
      runs.push(`${env.actorId}:${target}`);
    },
  });
  const normal = defineMutation({
    name: 'normal',
    requiresOnline: true,
    pendingUx: 'pending',
    args: retract.args,
    async run() {
      runs.push('normal');
    },
  });
  return mutationRegistry([retract, normal]);
}

async function server() {
  const db = SqlClientImplEmulatesSqlite.open();
  opened.push(db);
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  const runs: string[] = [];
  let n = 0;
  let admitted = true;
  const app = createSyncApp({
    now: () => now,
    createId: () => `id-${++n}`,
    getSql: () => db,
    queries: {},
    mutations: commands(runs),
    resolveAuth: async (req) =>
      req.headers.has('authorization')
        ? actor
        : { error: 'auth', reason: 'revoked' },
    authorizeMutation: async () => {
      if (!admitted) throw new MutationError('DENIED', 'Access denied.');
    },
  });
  function post(
    rows: readonly MutationRequestItem[],
    signedIn = true,
    path = WITHDRAWAL_PATH
  ) {
    return app.request(path, {
      method: 'POST',
      headers: {
        ...(signedIn ? { authorization: 'Bearer test-session' } : {}),
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ mutations: rows }),
    });
  }
  return {
    post,
    runs,
    db,
    refuse: () => {
      admitted = false;
    },
  };
}

test('withdrawals authenticate and authorize the same way as queued writes', async () => {
  const { post, runs, refuse } = await server();
  expect((await post([body], false)).status).toBe(401);
  refuse();
  const response = await post([body]);
  expect(await response.json()).toMatchObject({
    verdicts: [{ mutationId: body.id, status: 'rejected', code: 'DENIED' }],
  });
  expect(runs).toEqual([]);
});

test('an independent withdrawal keeps one receipt across delivery and a queued replay', async () => {
  const { post, runs, db } = await server();
  for (const path of [WITHDRAWAL_PATH, WITHDRAWAL_PATH, '/mutations']) {
    const response = await post([body], true, path);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: body.id, status: 'applied' }],
    });
  }
  expect(runs).toEqual(['alice:open']);
  expect(
    await db.query(
      sql<{
        mutation_id: string;
        queue_id: string;
        seq: number;
      }>`SELECT mutation_id, queue_id, seq FROM sync_engine_mutations_applied`
    )
  ).toEqual([{ mutation_id: body.id, queue_id: body.id, seq: 1 }]);
});

test('the independent route refuses ordinary commands, mixed batches and reused queues', async () => {
  const { post, runs } = await server();
  const normal = { ...body, name: 'normal' };
  for (const rows of [
    [],
    [normal],
    [body, normal],
    [body, body],
    [{ ...body, queueId: 'other' }],
    [{ ...body, seq: 2 }],
  ]) {
    expect((await post(rows)).status).toBe(400);
  }
  expect(runs).toEqual([]);
  expect((await post([normal], true, '/mutations')).status).toBe(200);
  expect(runs).toEqual(['normal']);
});

test('a withdrawal always waits for a server verdict', () => {
  const mutation = {
    name: 'bad',
    args: z.object({}),
    withdrawal: true,
    async run() {},
  } as const;
  expect(() => defineMutation({ ...mutation, requiresOnline: true })).toThrow(
    'server verdict'
  );
  expect(() => defineMutation({ ...mutation, pendingUx: 'pending' })).toThrow(
    'server verdict'
  );
});
