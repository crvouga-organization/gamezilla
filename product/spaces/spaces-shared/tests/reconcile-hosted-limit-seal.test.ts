import { expect, test } from 'bun:test';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { bindSaveWaveSeal } from '@platform/sync-engine-shared/predicted-write';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import { openConformanceDb } from '@product/permissions-shared/world';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const ACTOR = 'user_1';
const LATER_CREATED_AT = '2026-06-01T14:00:00.000Z';
const EARLIER_SERVER_NOW = '2026-06-01T12:00:00.000Z';

function withSealGuard(db: SqlClient) {
  let sealed = false;
  const guard = <T>(work: () => Promise<T>): Promise<T> => {
    if (sealed) {
      return Promise.reject(
        new Error(
          'Transaction has already ended; queries are not permitted after transaction completion'
        )
      );
    }
    return work();
  };
  const rawTx: SqlClient = {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    prepare: (q) => db.prepare(q),
    query: (q) => guard(() => db.query(q)),
    run: (q) => guard(() => db.run(q)),
    transaction: (fn) => guard(() => fn(rawTx)),
  };
  const scoped = attachRequestReadScope(propagateRequestMeta(db, rawTx));
  bindSaveWaveSeal(scoped, () => {
    sealed = true;
  });
  return { scoped, isSealed: () => sealed };
}

test('startSpace collapsing an existing hosted space does not seal the transaction before inserting the new space', async () => {
  const db = await openConformanceDb([...SPACES_TABLES, ...OUTBOX_TABLES]);
  try {
    const policy = buildPermissionPolicy({
      usageLimits: { hostedSpaces: { guest: 1, free: 1, paid: null } },
    });
    await db.run(
      sql`INSERT INTO client_config (id, value) VALUES ('permission_policy', ${JSON.stringify(policy)})`
    );
    await db.run(sql`
      INSERT INTO spaces (id, host_id, host_member_id, created_at)
      VALUES ('later-space', 'device_1', ${ACTOR}, ${LATER_CREATED_AT})
    `);
    const { scoped, isSealed } = withSealGuard(db);
    let next = 0;
    const env: MutationEnv = {
      actorId: ACTOR,
      deviceId: 'device_2',
      accountId: null,
      isAnon: true,
      now: () => new Date(EARLIER_SERVER_NOW),
      serverNow: () => new Date(EARLIER_SERVER_NOW),
      createId: () => `evt-${String((next += 1))}`,
    };
    const { tx } = wrapMutationDb(scoped, env);
    await startSpaceMutation.run({ tx, env }, { spaceId: 'earlier-space' });

    const spaces = await db.query<{
      id: string;
      stopped_at: string | null;
      hosting_limit_reached: number | boolean | null;
    }>(
      sql`SELECT id, stopped_at, hosting_limit_reached FROM spaces ORDER BY id ASC`
    );
    expect(spaces).toEqual([
      { id: 'earlier-space', stopped_at: null, hosting_limit_reached: 1 },
      {
        id: 'later-space',
        stopped_at: EARLIER_SERVER_NOW,
        hosting_limit_reached: null,
      },
    ]);
    expect(isSealed()).toBe(false);
  } finally {
    await db.disconnect();
  }
});
