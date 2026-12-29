import { describe, expect, test } from 'bun:test';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import { openConformanceDb } from '@product/permissions-shared/world';
import { reconcileHostedLimit } from '@product/spaces-shared/reconcile-hosted-limit';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const ACTOR = 'user_1';
const EXISTING_CREATED_AT = '2026-06-01T10:00:00.000Z';
const SERVER_NOW = '2026-06-01T12:00:00.000Z';
const SKEWED_PAST_CLIENT_NOW = '2020-01-01T00:00:00.000Z';

function serverEnv(): MutationEnv {
  let next = 0;
  return {
    actorId: ACTOR,
    deviceId: 'device_2',
    accountId: null,
    isAnon: true,
    now: () => new Date(SKEWED_PAST_CLIENT_NOW),
    serverNow: () => new Date(SERVER_NOW),
    createId: () => `evt-${String((next += 1))}`,
  };
}

async function openSeededDb() {
  const db = await openConformanceDb([...SPACES_TABLES, ...OUTBOX_TABLES]);
  const policy = buildPermissionPolicy({
    usageLimits: { hostedSpaces: { guest: 1, free: 1, paid: null } },
  });
  await db.run(
    sql`INSERT INTO client_config (id, value) VALUES ('permission_policy', ${JSON.stringify(policy)})`
  );
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, created_at)
    VALUES ('existing-space', 'device_1', ${ACTOR}, ${EXISTING_CREATED_AT})
  `);
  return db;
}

describe('authoritative server time for hosted space limit', () => {
  test('reconcileHostedLimit rejects a skewed-backward client clock instead of collapsing existing spaces', async () => {
    const db = await openSeededDb();
    try {
      const env = serverEnv();
      await expect(
        reconcileHostedLimit(db, env, {
          spaceId: 'new-space',
          memberId: ACTOR,
          now: SKEWED_PAST_CLIENT_NOW,
        })
      ).rejects.toThrow(MutationError);

      const live = await db.query<{ id: string; stopped_at: string | null }>(
        sql`SELECT id, stopped_at FROM spaces WHERE id = 'existing-space'`
      );
      expect(live).toEqual([{ id: 'existing-space', stopped_at: null }]);
    } finally {
      await db.disconnect();
    }
  });

  test('startSpaceMutation uses serverNow on the server instead of a skewed-backward client clock', async () => {
    const db = await openSeededDb();
    try {
      const env = serverEnv();
      const { tx } = wrapMutationDb(db, env);
      await expect(
        startSpaceMutation.run({ tx, env }, { spaceId: 'hijack-space' })
      ).rejects.toThrow(MutationError);

      const live = await db.query<{ id: string; stopped_at: string | null }>(
        sql`SELECT id, stopped_at FROM spaces WHERE id = 'existing-space'`
      );
      expect(live).toEqual([{ id: 'existing-space', stopped_at: null }]);
    } finally {
      await db.disconnect();
    }
  });
});
