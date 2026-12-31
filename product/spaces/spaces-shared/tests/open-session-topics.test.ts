import { expect, test } from 'bun:test';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { partitionFanoutRowsByTopic } from '@platform/sync-engine-shared/partition-fanout-rows';
import { topicsFromWriteCapture } from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { openConformanceDb } from '@product/permissions-shared/world';
import {
  closeSession,
  stopSpace,
  writeOpenSession,
} from '@product/spaces-shared/space-mutation-helpers';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { SPACES_TOPIC_MAP } from '@product/spaces-shared/topic-map';

const NOW = '2026-12-28T08:00:00.000Z';
const HOST = envOf('host', 'hosts-phone');
const GUEST = envOf('guest', 'guests-phone');
type Env = ReturnType<typeof envOf>;
type Tx = ReturnType<typeof wrapMutationDb>['tx'];

function envOf(actorId: string, deviceId: string) {
  return {
    actorId,
    deviceId,
    accountId: null,
    isAnon: true,
    now: () => new Date(NOW),
    serverNow: () => new Date(NOW),
    createId: () => 'minted-id',
  };
}

async function seed(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, visibility, created_at, updated_at)
    VALUES (${'trip'}, ${HOST.deviceId}, ${HOST.actorId}, ${'public'}, ${NOW}, ${NOW})
  `);
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined, participation_revision, created_at, updated_at)
    VALUES (${'seat'}, ${'trip'}, ${GUEST.actorId}, ${true}, ${1}, ${NOW}, ${NOW})
  `);
}

async function toldAbout(
  db: SqlClient,
  env: Env,
  write: (tx: Tx) => Promise<void>
) {
  return await db.transaction(async (raw) => {
    const { tx, getCapture } = wrapMutationDb(raw, env);
    await write(tx);
    const capture = getCapture();
    const args = { topicMap: SPACES_TOPIC_MAP, ctx: env, db: tx };
    const topics = await topicsFromWriteCapture({ ...args, capture });
    const rows = await partitionFanoutRowsByTopic({
      ...args,
      rows: capture.images,
    });
    return {
      topics,
      devices: [...rows].flatMap(([topic, tables]) =>
        (tables['spaces_open_sessions'] ?? []).map(
          (row) => `${topic} learns ${String(row['device_id'])}`
        )
      ),
    };
  });
}

test('a person hears that their own device entered and left a space', async () => {
  const db = await openConformanceDb([...SPACES_TABLES, ...OUTBOX_TABLES]);
  try {
    await seed(db);
    const entered = await toldAbout(db, GUEST, (tx) =>
      writeOpenSession(tx, GUEST, {
        spaceId: 'trip',
        joinAnnounced: true,
        revision: 1,
      })
    );
    expect(entered.devices).toEqual(['user:guest learns guests-phone']);
    const left = await toldAbout(db, GUEST, (tx) =>
      closeSession(tx, GUEST, 'trip')
    );
    expect(left.devices).toEqual(['user:guest learns guests-phone']);
  } finally {
    await db.disconnect();
  }
});

// regression: a-stopped-space-names-the-devices-of-its-guests
test('a host who stops a space learns nothing about the devices of the people in it', async () => {
  const db = await openConformanceDb([...SPACES_TABLES, ...OUTBOX_TABLES]);
  try {
    await db.run(
      sql`CREATE TABLE friends_friendships (user_low TEXT, user_high TEXT, deleted_at TEXT)`
    );
    await seed(db);
    for (const env of [HOST, GUEST])
      await toldAbout(db, env, (tx) =>
        writeOpenSession(tx, env, {
          spaceId: 'trip',
          joinAnnounced: true,
          revision: 1,
        })
      );
    const stopped = await toldAbout(db, HOST, (tx) =>
      stopSpace(tx, HOST, 'trip')
    );
    expect(stopped.topics).toEqual(['room:trip', 'user:guest', 'user:host']);
    expect(stopped.devices).toEqual(['user:host learns hosts-phone']);
    const open = await db.query(
      sql<{
        id: string;
      }>`SELECT id FROM spaces_open_sessions WHERE deleted_at IS NULL`
    );
    expect(open).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
