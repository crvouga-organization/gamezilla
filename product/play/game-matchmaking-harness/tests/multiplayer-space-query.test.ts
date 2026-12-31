import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import {
  DEVICE,
  HOST,
  openMultiplayerQueryFixture,
  SPACE,
  TOMBSTONE,
} from './multiplayer-query-fixture';

// regression: chess-space-query-tombstone-filter
test('the multiplayer space snapshot passes server SQL enforcement and includes tombstones', async () => {
  const db = await openMultiplayerQueryFixture();
  try {
    for (const actorId of [HOST, 'watcher']) {
      const response = await runQuery(
        {
          db,
          registry: queryRegistry([multiplayerSpaceQuery]),
          auth: {
            actorId,
            deviceId: actorId === HOST ? DEVICE : 'watcher-device',
            accountId: null,
            isAnon: true,
            now: () => new Date(TOMBSTONE),
          },
          nextCheckpoint: () => '1',
          strictQueryLimits: true,
        },
        { name: multiplayerSpaceQuery.name, params: { spaceId: SPACE } }
      );
      expect(response.status).toBe('ok');
      if (response.status !== 'ok' || !('tables' in response))
        throw new Error('expected an entity snapshot');
      for (const table of [
        'chess_multiplayer_players',
        'chess_multiplayer_games',
        'chess_opponent_searches',
      ]) {
        expect(response.tables[table]).toEqual([
          expect.objectContaining({ deleted_at: TOMBSTONE }),
        ]);
      }
      expect(response.tables['profile']).toEqual([
        expect.objectContaining({
          id: 'opponent',
          deleted_at: TOMBSTONE,
          username: '',
          username_norm: null,
          avatar_config: null,
        }),
      ]);
    }
  } finally {
    await db.disconnect();
  }
});

test('profiles of games owned by a space member who is not the host are returned', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...PROFILE_TABLES,
    ...MULTIPLAYER_TABLES,
  ]);
  try {
    await db.run(sql`
      INSERT INTO spaces (id, host_id, host_member_id, deleted_at)
      VALUES (${SPACE}, ${DEVICE}, ${HOST}, ${null})`);
    await db.run(sql`
      INSERT INTO spaces_users (id, space_id, user_id, joined, participation_revision, deleted_at)
      VALUES (${spaceUserEntityId(SPACE, 'watcher')}, ${SPACE}, ${'watcher'}, ${true}, ${0}, ${null})`);
    await db.run(sql`
      INSERT INTO chess_multiplayer_players (id, owner_id, game_id, deleted_at)
      VALUES (${'player-2'}, ${'watcher'}, ${'game-2'}, ${null})`);
    await db.run(sql`
      INSERT INTO chess_multiplayer_games (id, white_id, black_id, deleted_at)
      VALUES (${'game-2'}, ${'watcher'}, ${'guest'}, ${null})`);
    await db.run(sql`
      INSERT INTO profile (id, username, username_norm, avatar_config, deleted_at)
      VALUES (${'guest'}, ${'Guest'}, ${'guest'}, ${'{}'}, ${null})`);
    const response = await runQuery(
      {
        db,
        registry: queryRegistry([multiplayerSpaceQuery]),
        auth: {
          actorId: HOST,
          deviceId: DEVICE,
          accountId: null,
          isAnon: true,
          now: () => new Date('2026-10-05T11:42:24.881Z'),
        },
        nextCheckpoint: () => '1',
        strictQueryLimits: true,
      },
      { name: multiplayerSpaceQuery.name, params: { spaceId: SPACE } }
    );
    expect(response.status).toBe('ok');
    if (response.status !== 'ok' || !('tables' in response))
      throw new Error('expected an entity snapshot');
    expect(response.tables['profile']).toEqual([
      expect.objectContaining({ id: 'guest', username: 'Guest' }),
    ]);
  } finally {
    await db.disconnect();
  }
});
