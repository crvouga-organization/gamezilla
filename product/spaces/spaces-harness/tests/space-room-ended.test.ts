import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { spaceRoomEnded } from '@product/spaces-server/space-room-ended';

const NOW = '2026-12-27T08:00:00.000Z';
const HOST = 'host-account';
const FRIEND = 'friend-account';
const STRANGER = 'stranger-account';
const SPACE = 'the-space';

type SpaceRow = {
  readonly visibility?: 'public' | 'private';
  readonly stoppedAt?: string | null;
  readonly endedAt?: string | null;
  readonly deletedAt?: string | null;
};

async function openWorld(space: SpaceRow): Promise<SqlClient> {
  const db = await openConformanceDb(SPACE_TABLES);
  await db.run(sql`
    INSERT INTO spaces (
      id, title, host_id, host_member_id, host_account_id, visibility,
      stopped_at, ended_at, created_at, updated_at, deleted_at
    ) VALUES (
      ${SPACE}, ${null}, ${HOST}, ${HOST}, ${HOST},
      ${space.visibility ?? 'public'}, ${space.stoppedAt ?? null},
      ${space.endedAt ?? null}, ${NOW}, ${NOW}, ${space.deletedAt ?? null}
    )
  `);
  await db.run(sql`
    INSERT INTO friends_friendships (
      id, user_low, user_high, created_at, updated_at, deleted_at
    ) VALUES (${'friendship'}, ${FRIEND}, ${HOST}, ${NOW}, ${NOW}, ${null})
  `);
  return db;
}

async function endedFor(
  space: SpaceRow,
  person: string,
  topic = `space:${SPACE}`
): Promise<boolean> {
  const db = await openWorld(space);
  try {
    return await spaceRoomEnded({
      db,
      topic,
      actor: { memberId: person, deviceId: `${person}-phone`, accountId: null },
      nowMs: Date.parse(NOW),
    });
  } finally {
    await db.disconnect();
  }
}

test('a stopped or ended space has ended for everyone who could open it', async () => {
  for (const person of [HOST, FRIEND, STRANGER]) {
    expect(await endedFor({ stoppedAt: NOW }, person)).toBe(true);
    expect(await endedFor({ endedAt: NOW }, person)).toBe(true);
  }
});

test('a live space, a deleted one, and one that never was have not ended', async () => {
  expect(await endedFor({}, HOST)).toBe(false);
  expect(await endedFor({ stoppedAt: NOW, deletedAt: NOW }, HOST)).toBe(false);
  expect(await endedFor({ stoppedAt: NOW }, HOST, 'space:another')).toBe(false);
});

test('a private space tells only its own people that it stopped', async () => {
  const stopped: SpaceRow = { visibility: 'private', stoppedAt: NOW };
  expect(await endedFor(stopped, HOST)).toBe(true);
  expect(await endedFor(stopped, FRIEND)).toBe(true);
  expect(await endedFor(stopped, STRANGER)).toBe(false);
});

test('a room that is no space is not this answer to give', async () => {
  expect(await endedFor({ stoppedAt: NOW }, HOST, 'game:another')).toBe(false);
});
