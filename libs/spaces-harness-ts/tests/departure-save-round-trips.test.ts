import { expect, test } from 'bun:test';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { SPACE_TABLES } from '@libs/spaces-harness-ts/space-decision-world';
import { joinSpaceMutation } from '@libs/spaces-shared-ts/join-space-mutation';
import { leaveSpaceMutation } from '@libs/spaces-shared-ts/leave-space-mutation';
import { startSpaceMutation } from '@libs/spaces-shared-ts/start-space-mutation';
import { stopSpaceMutation } from '@libs/spaces-shared-ts/stop-space-mutation';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';

const NOW = Date.parse('2026-12-17T00:00:00.000Z');
const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const HOST = 'bd77dc60-49af-491b-91d4-21e8856ca939';
const GUEST = '0b6f1f52-52f4-4c43-9d55-0d4d4a6d8a57';

function waitsSinceAnnounced(inner: SqlClient) {
  const state: { announced: number | null } = { announced: null };
  let answered = 0;
  const statement = async <T>(
    query: Sql<unknown>,
    exec: () => Promise<T>
  ): Promise<T> => {
    const roundTrip = answered + 1;
    if (query.sql.includes('INSERT INTO outbox_events'))
      state.announced ??= roundTrip;
    await new Promise((resolve) => setImmediate(resolve));
    try {
      return await exec();
    } finally {
      answered = Math.max(answered, roundTrip);
    }
  };
  const observe = (client: SqlClient): SqlClient => ({
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    prepare: (q) => client.prepare(q),
    query: (q) => statement(q, () => client.query(q)),
    run: (q) => statement(q, () => client.run(q)),
    transaction: (body, mode) => client.transaction(body, mode),
  });
  const db: SqlClient = {
    ...inner,
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    prepare: (q) => inner.prepare(q),
    query: (q) => inner.query(q),
    run: (q) => inner.run(q),
    transaction: (body, mode) =>
      inner.transaction((tx) => body(observe(tx)), mode),
  };
  return {
    db,
    waits: async (save: () => Promise<void>) => {
      state.announced = null;
      await save();
      const readAnnounced = (): number | null => state.announced;
      const announced = readAnnounced();
      if (announced === null) throw new Error('the save announced nothing');
      return answered - announced + 1;
    },
  };
}

async function openWorld() {
  const raw = await openConformanceDb(SPACE_TABLES);
  await reconcileSqliteSchema(raw, syncEngineServerSchema);
  await reconcileOutbox(raw);
  const counted = waitsSinceAnnounced(raw);
  let ids = 0;
  let actor = HOST;
  let seq = 0;
  const app = createSyncApp({
    resolveAuth: () =>
      Promise.resolve({
        actorId: actor,
        deviceId: actor,
        accountId: null,
        isAnon: true,
      }),
    getSql: () => counted.db,
    queries: {},
    mutations: mutationRegistry([
      startSpaceMutation,
      joinSpaceMutation,
      leaveSpaceMutation,
      stopSpaceMutation,
    ]),
    now: () => NOW,
    createId: () => `departure-${++ids}`,
    nextCheckpoint: () => '1',
  });
  const save = async (by: string, name: string) => {
    actor = by;
    seq += 1;
    const response = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: `${name}-${seq}`,
            name,
            args: JSON.stringify({ spaceId: SPACE }),
            clientId: by,
            seq,
            createdAt: new Date(NOW).toISOString(),
            originTraceparent: null,
          },
        ],
      }),
    });
    expect(await response.json()).toMatchObject({
      verdicts: [{ status: 'applied' }],
    });
  };
  return { raw, save, waits: counted.waits };
}

// regression: departure-announced-before-its-own-writes-are-sent
test('a join, a leave and a stop send their writes with the announcement', async () => {
  const world = await openWorld();
  try {
    await world.save(HOST, 'startSpace');
    const joining = await world.waits(() => world.save(GUEST, 'joinSpace'));
    const leaving = await world.waits(() => world.save(GUEST, 'leaveSpace'));
    const stopping = await world.waits(() => world.save(HOST, 'stopSpace'));
    expect(joining).toBeLessThanOrEqual(2);
    expect(leaving).toBeLessThanOrEqual(2);
    expect(stopping).toBeLessThanOrEqual(2);
    expect(
      await world.raw.query(sql<Record<string, unknown>>`
        SELECT
          (SELECT COUNT(*) FROM spaces WHERE id = ${SPACE} AND stopped_at IS NOT NULL) AS stopped,
          (SELECT COUNT(*) FROM spaces_users WHERE space_id = ${SPACE} AND deleted_at IS NULL) AS seats,
          (SELECT COUNT(*) FROM spaces_open_sessions WHERE space_id = ${SPACE} AND deleted_at IS NULL) AS sessions
      `)
    ).toEqual([{ stopped: 1, seats: 1, sessions: 0 }]);
  } finally {
    await world.raw.disconnect();
  }
});
