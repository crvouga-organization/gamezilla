import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  propagateRequestMeta,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { multiplayerRoomGrants } from '@product/game-session-server/multiplayer-room-server';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const NOW_MS = Date.parse('2026-12-18T17:00:00.000Z');
const NOW_ISO = new Date(NOW_MS).toISOString();

async function seedActiveSpaceMatch(db: SqlClient): Promise<void> {
  await db.run(sql`INSERT INTO spaces (
    id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at
  ) VALUES (
    ${'space-1'}, ${'host-1'}, ${'host-1'}, ${null},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
  await db.run(sql`INSERT INTO spaces_users (
    id, space_id, user_id, joined, created_at, updated_at, deleted_at
  ) VALUES (
    ${spaceUserEntityId('space-1', 'guest-1')}, ${'space-1'}, ${'guest-1'}, ${true},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
  await db.run(sql`INSERT INTO chess_multiplayer_players (
    id, owner_id, game_id, created_at, updated_at, deleted_at
  ) VALUES (
    ${'player-1'}, ${'host-1'}, ${'game-1'},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
}

test('multiplayerRoomGrants ignores non-match topics', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
  ]);
  try {
    expect(
      await multiplayerRoomGrants({
        db,
        topic: 'other:game-1',
        actor: { memberId: 'host-1', deviceId: 'dev-host', accountId: null },
        nowMs: NOW_MS,
      })
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('multiplayerRoomGrants authorizes active space hosts and joined guests while denying outsiders', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
  ]);
  try {
    await seedActiveSpaceMatch(db);
    const topic = matchRoomTopic('game-1');
    const grantsFor = (memberId: string) =>
      multiplayerRoomGrants({
        db,
        topic,
        actor: { memberId, deviceId: memberId, accountId: null },
        nowMs: NOW_MS,
      });

    expect(await grantsFor('host-1')).toContain(
      PERMISSION.gameMultiplayerWatch
    );
    expect(await grantsFor('host-1')).toContain(
      PERMISSION.gameMultiplayerPlay
    );
    expect(await grantsFor('host-1')).toContain(
      PERMISSION.gameMultiplayerResign
    );
    expect(await grantsFor('guest-1')).toContain(
      PERMISSION.gameMultiplayerWatch
    );
    expect(await grantsFor('guest-1')).toContain(
      PERMISSION.gameMultiplayerPlay
    );
    expect(await grantsFor('guest-1')).toContain(
      PERMISSION.gameMultiplayerResign
    );
    expect(await grantsFor('outsider-1')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('multiplayerRoomGrants denies guests blocked in either direction by a seated player', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
  ]);
  try {
    await seedActiveSpaceMatch(db);
    await db.run(sql`INSERT INTO friends_blocks (
      id, blocker_id, blocked_id, created_at, updated_at, deleted_at
    ) VALUES (${'block-1'}, ${'host-1'}, ${'guest-1'}, ${NOW_ISO}, ${NOW_ISO}, ${null})`);
    const grants = await multiplayerRoomGrants({
      db,
      topic: matchRoomTopic('game-1'),
      actor: { memberId: 'guest-1', deviceId: 'guest-1', accountId: null },
      nowMs: NOW_MS,
    });
    expect(grants).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('everything that decides who may enter a match room is asked for at once', async () => {
  const stored = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...BILLING_TABLES,
  ]);
  try {
    await seedActiveSpaceMatch(stored);
    const scoped = withScopedRequestCache(stored);
    let waves = 0;
    let inFlight = 0;
    const db = propagateRequestMeta<SqlClient>(scoped, {
      ...scoped,
      query: async (statement) => {
        if (inFlight === 0) waves += 1;
        inFlight += 1;
        await new Promise((resolve) => setImmediate(resolve));
        try {
          return await scoped.query(statement);
        } finally {
          inFlight -= 1;
        }
      },
    });
    const grants = await multiplayerRoomGrants({
      db,
      topic: matchRoomTopic('game-1'),
      actor: {
        memberId: 'guest-1',
        deviceId: 'tablet',
        accountId: 'guest-1',
      },
      nowMs: NOW_MS,
    });
    expect(grants).toContain(PERMISSION.gameMultiplayerWatch);
    expect(waves).toBe(1);
  } finally {
    await stored.disconnect();
  }
});
