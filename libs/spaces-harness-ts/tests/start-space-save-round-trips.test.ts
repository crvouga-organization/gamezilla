import { expect, test } from 'bun:test';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { SPACE_TABLES } from '@libs/spaces-harness-ts/space-decision-world';
import { startSpaceMutation } from '@libs/spaces-shared-ts/start-space-mutation';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createSyncApp } from '@pkgs/sync-engine-server-ts/create-sync-app';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { syncEngineServerSchema } from '@pkgs/sync-engine-shared-ts/tables';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_VERSION,
} from '@pkgs/sync-engine-shared-ts/v2';

const NOW = Date.parse('2026-12-17T00:00:00.000Z');
const SPACE = 'f724f291-a735-477a-b014-e07c4d070f8c';
const ACTOR = 'bd77dc60-49af-491b-91d4-21e8856ca939';

function countRoundTrips(inner: SqlClient) {
  let inTransaction = 0;
  let answered = 0;
  const statement = async <T>(exec: () => Promise<T>): Promise<T> => {
    if (inTransaction === 0) return exec();
    const roundTrip = answered + 1;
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
    query: (q) => statement(() => client.query(q)),
    run: (q) => statement(() => client.run(q)),
    transaction: (body, mode) => client.transaction(body, mode),
  });
  const db: SqlClient = {
    ...observe(inner),
    transaction: (body, mode) =>
      inner.transaction(async (tx) => {
        inTransaction += 1;
        try {
          return await body(observe(tx));
        } finally {
          inTransaction -= 1;
        }
      }, mode),
  };
  return { db, roundTrips: () => answered };
}

// regression: start-space-save-waits-on-independent-writes
test('saving a new space does not wait on each independent write in turn', async () => {
  const raw = await openConformanceDb(SPACE_TABLES);
  try {
    await reconcileSqliteSchema(raw, syncEngineServerSchema);
    await reconcileOutbox(raw);
    const { db, roundTrips } = countRoundTrips(raw);
    let ids = 0;
    const app = createSyncApp({
      resolveAuth: async () => ({
        actorId: ACTOR,
        deviceId: ACTOR,
        accountId: null,
        isAnon: true,
      }),
      getSql: () => db,
      queries: {},
      mutations: mutationRegistry([startSpaceMutation]),
      now: () => NOW,
      createId: () => `save-${++ids}`,
      nextCheckpoint: () => '1',
    });

    const response = await app.request('http://test/mutations', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SYNC_PROTOCOL_HEADER]: String(SYNC_PROTOCOL_VERSION),
      },
      body: JSON.stringify({
        mutations: [
          {
            id: 'start',
            name: 'startSpace',
            args: JSON.stringify({ spaceId: SPACE }),
            clientId: 'client',
            seq: 1,
            createdAt: new Date(NOW).toISOString(),
            originTraceparent: null,
          },
        ],
      }),
    });

    expect(await response.json()).toMatchObject({
      verdicts: [{ mutationId: 'start', status: 'applied' }],
    });
    expect(
      await raw.query(sql<Record<string, unknown>>`
        SELECT
          (SELECT COUNT(*) FROM spaces WHERE id = ${SPACE}) AS spaces,
          (SELECT COUNT(*) FROM spaces_users WHERE space_id = ${SPACE}) AS seats,
          (SELECT COUNT(*) FROM spaces_open_sessions WHERE space_id = ${SPACE}) AS sessions
      `)
    ).toEqual([{ spaces: 1, seats: 1, sessions: 1 }]);
    expect(roundTrips()).toBeLessThanOrEqual(6);
  } finally {
    await raw.disconnect();
  }
});
