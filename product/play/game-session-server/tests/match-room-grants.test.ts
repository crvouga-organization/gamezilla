import { expect, test } from 'bun:test';
import { matchRoomTopic } from '@libs/game-matchmaking-shared-ts/match-room';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { multiplayerRoomGrants } from '@libs/game-session-server-ts/multiplayer-room-server';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { spaceUserEntityId } from '@libs/spaces-shared-ts/participation-ids';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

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
  const db = await openConformanceDb([...SPACES_TABLES, ...MULTIPLAYER_TABLES]);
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
  const db = await openConformanceDb([...SPACES_TABLES, ...MULTIPLAYER_TABLES]);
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
    expect(await grantsFor('guest-1')).toContain(
      PERMISSION.gameMultiplayerWatch
    );
    expect(await grantsFor('outsider-1')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
