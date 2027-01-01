import { expect, test } from 'bun:test';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { createSyncApp } from '@platform/sync-engine-server/create-sync-app';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import {
  CHANGES_KNOWN_PER_MONTH,
  forgetSettledReceipts,
  RECEIPT_KEPT_MS,
} from '@platform/sync-engine-server/known-mutations';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { syncEngineServerSchema } from '@platform/sync-engine-shared/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import * as z from 'zod';
import { openServerThatForgets } from './known-mutations-fixture';

const START = '2026-12-28T19:00:00.000Z';
const KEY_LENGTH = 12;

const keyOf = (id: string): string => sha256Hex(id).slice(0, KEY_LENGTH);

const verdictsSchema = z.object({
  verdicts: z.array(z.object({ status: z.string() })),
});

type SendArgs = {
  readonly id: string;
  readonly name?: string;
  readonly args?: Record<string, unknown>;
  readonly clientId: string;
};

async function sendHarnessMutation(
  app: ReturnType<typeof createSyncApp>,
  nowMs: number,
  { id, name = 'save', args, clientId }: SendArgs
) {
  const response = await app.request('http://example.test/mutations', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
    },
    body: JSON.stringify({
      mutations: [
        {
          id,
          name,
          args: JSON.stringify(args ?? { id }),
          clientId,
          seq: 1,
          createdAt: new Date(nowMs).toISOString(),
          originTraceparent: null,
        },
      ],
    }),
  });
  expect(response.status).toBe(200);
  return verdictsSchema.parse(await response.json()).verdicts[0]?.status;
}

async function openClientIdHarness(hintDeviceId?: string) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(db, syncEngineServerSchema);
  const state = { nowMs: Date.parse(START), ids: 0, allow: true };
  const effects: string[] = [];
  const save = defineMutation({
    name: 'save',
    args: z.object({ id: z.string() }),
    async run(_ctx, { id }) {
      if (!state.allow) throw new MutationError('refused', 'No.');
      effects.push(id);
    },
  });
  const serverOp = defineMutation({
    name: 'serverOp',
    execution: 'server',
    args: z.object({ key: z.string() }),
    result: z.object({ ok: z.boolean() }),
    requiresOnline: true,
    expiresAfterMs: 60 * 60_000,
  });
  const auth = {
    actorId: 'alice',
    deviceId: 'dev-a',
    accountId: 'alice',
    isAnon: false,
  };
  const app = createSyncApp({
    resolveAuth: async () => auth,
    ...(hintDeviceId === undefined
      ? {}
      : { resolveAuthHint: () => ({ ...auth, deviceId: hintDeviceId }) }),
    getSql: () => db,
    queries: {},
    mutations: mutationRegistry([save, serverOp]),
    executors: {
      serverOp: implementMutation(serverOp, {
        execute: async () => ({ ok: true }),
      }),
    },
    now: () => state.nowMs,
    createId: () => `id-${++state.ids}`,
  });
  const send = (args: SendArgs) => sendHarnessMutation(app, state.nowMs, args);
  return { db, state, effects, send };
}

test('Attack A: forged clientId cannot replay an applied mutation after its receipt is pruned', async () => {
  const h = await openClientIdHarness();
  try {
    expect(await h.send({ id: 'm-forged-a', clientId: 'dev-a' })).toBe(
      'applied'
    );
    expect(h.effects).toEqual(['m-forged-a']);
    h.state.nowMs += RECEIPT_KEPT_MS + 1;
    await forgetSettledReceipts(h.db, { nowMs: h.state.nowMs, limit: 25 });
    expect(await h.send({ id: 'm-forged-a', clientId: 'dev-b' })).toBe(
      'applied'
    );
    expect(h.effects).toEqual(['m-forged-a']);
  } finally {
    await h.db.disconnect();
  }
});

test('Attack A2: forged clientId cannot poison another device bucket, rejection, or operation row', async () => {
  const h = await openClientIdHarness();
  try {
    expect(await h.send({ id: 'm-applied-spoof', clientId: 'victim' })).toBe(
      'applied'
    );
    h.state.allow = false;
    expect(await h.send({ id: 'm-rejected-spoof', clientId: 'victim' })).toBe(
      'rejected'
    );
    expect(
      await h.send({
        id: 'm-op-spoof',
        name: 'serverOp',
        args: { key: 'k' },
        clientId: 'victim',
      })
    ).toBe('applied');
    expect(
      await h.db.query(
        sql<{
          id: string;
          client_id: string;
        }>`SELECT id, client_id FROM sync_engine_mutations_applied ORDER BY id`
      )
    ).toEqual([
      { id: 'm-applied-spoof', client_id: 'dev-a' },
      { id: 'm-op-spoof', client_id: 'dev-a' },
      { id: 'm-rejected-spoof', client_id: 'dev-a' },
    ]);
    expect(
      await h.db.query(
        sql<{
          mutation_id: string;
          client_id: string;
        }>`SELECT mutation_id, client_id FROM sync_engine_write_rejections`
      )
    ).toEqual([{ mutation_id: 'm-rejected-spoof', client_id: 'dev-a' }]);
    expect(
      await h.db.query(
        sql<{
          mutation_id: string;
          client_id: string;
        }>`SELECT mutation_id, client_id FROM sync_engine_operations`
      )
    ).toEqual([{ mutation_id: 'm-op-spoof', client_id: 'dev-a' }]);
    h.state.nowMs += RECEIPT_KEPT_MS + 1;
    await forgetSettledReceipts(h.db, { nowMs: h.state.nowMs, limit: 25 });
    expect(
      await h.db.query(
        sql<{
          id: string;
        }>`SELECT id FROM sync_engine_known_mutations ORDER BY id`
      )
    ).toEqual([{ id: '2026-12:acct:alice' }, { id: '2026-12:dev-a' }]);
  } finally {
    await h.db.disconnect();
  }
});

test('Attack A3: forged clientId pointing at a victim known bucket does not block a fresh mutation', async () => {
  const h = await openClientIdHarness();
  try {
    const now = new Date(h.state.nowMs).toISOString();
    await h.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:victim'}, ${keyOf('m-fresh-spoof')}, ${now}, ${now}, ${null})
    `);
    expect(await h.send({ id: 'm-fresh-spoof', clientId: 'victim' })).toBe(
      'applied'
    );
    expect(h.effects).toEqual(['m-fresh-spoof']);
    expect(
      await h.db.query(
        sql<{
          id: string;
          client_id: string;
        }>`SELECT id, client_id FROM sync_engine_mutations_applied`
      )
    ).toEqual([{ id: 'm-fresh-spoof', client_id: 'dev-a' }]);
  } finally {
    await h.db.disconnect();
  }
});

test('Attack A4: stale resolveAuthHint deviceId cannot misattribute client_id or bypass known_mutations', async () => {
  const h = await openClientIdHarness('stale-dev');
  try {
    expect(await h.send({ id: 'm-hint-a', clientId: 'stale-dev' })).toBe(
      'applied'
    );
    expect(h.effects).toEqual(['m-hint-a']);
    h.state.nowMs += RECEIPT_KEPT_MS + 1;
    await forgetSettledReceipts(h.db, { nowMs: h.state.nowMs, limit: 25 });
    expect(
      await h.db.query(
        sql<{
          id: string;
        }>`SELECT id FROM sync_engine_known_mutations ORDER BY id`
      )
    ).toEqual([{ id: '2026-12:acct:alice' }, { id: '2026-12:dev-a' }]);
    expect(await h.send({ id: 'm-hint-a', clientId: 'stale-dev' })).toBe(
      'applied'
    );
    expect(h.effects).toEqual(['m-hint-a']);
  } finally {
    await h.db.disconnect();
  }
});

test('Attack A5: stale device hint cannot bypass a legacy device-only mark', async () => {
  const h = await openClientIdHarness('stale-dev');
  try {
    const now = new Date(h.state.nowMs).toISOString();
    const id = 'legacy-change';
    await h.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:dev-a'}, ${keyOf(id)}, ${now}, ${now}, ${null})
    `);
    expect(await h.send({ id, clientId: 'stale-dev' })).toBe('applied');
    expect(h.effects).toEqual([]);
    expect(
      await h.db.query(sql<{ id: string }>`
      SELECT id FROM sync_engine_mutations_applied
    `)
    ).toEqual([]);
  } finally {
    await h.db.disconnect();
  }
});

test('Attack C: filling a device monthly bucket to CHANGES_KNOWN_PER_MONTH cannot drop settled receipts or allow replay', async () => {
  const server = await openServerThatForgets(START);
  try {
    const now = new Date(server.now()).toISOString();
    const fullBucket = keyOf('filler').repeat(CHANGES_KNOWN_PER_MONTH);
    await server.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${'2026-12:phone'}, ${fullBucket}, ${now}, ${now}, ${null})
    `);
    const victim = server.change('m-cap-victim');
    expect(await server.send(victim)).toBe('applied');
    expect(server.effects()).toEqual(['m-cap-victim']);
    server.wait(RECEIPT_KEPT_MS + 1);
    await forgetSettledReceipts(server.db, { nowMs: server.now(), limit: 25 });
    expect(
      await server.send({
        ...victim,
        createdAt: new Date(server.now()).toISOString(),
      })
    ).toBe('applied');
    expect(server.effects()).toEqual(['m-cap-victim']);
  } finally {
    await server.db.disconnect();
  }
});
