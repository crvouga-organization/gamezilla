import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { multiplayerSpaceQuery } from '@product/match-projection-shared/multiplayer-space-query';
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

test('a watcher cannot bypass the audience rules through space sync', async () => {
  const db = await openMultiplayerQueryFixture();
  const boards = async () => {
    const result = await runQuery(
      {
        db,
        registry: queryRegistry([multiplayerSpaceQuery]),
        auth: {
          actorId: 'watcher',
          deviceId: 'watcher-device',
          accountId: null,
          isAnon: true,
          now: () => new Date(TOMBSTONE),
        },
        nextCheckpoint: () => '2',
        strictQueryLimits: true,
      },
      { name: multiplayerSpaceQuery.name, params: { spaceId: SPACE } }
    );
    if (result.status === 'denied') return [];
    if (result.status !== 'ok' || !('tables' in result))
      throw new Error('missing space snapshot');
    expect(JSON.stringify(result.tables)).not.toContain('secret-hand');
    return result.tables['chess_multiplayer_games'];
  };
  try {
    await db.run(
      sql`UPDATE chess_multiplayer_games SET deleted_at=NULL, stakes='casual'`
    );
    await db.run(
      sql`INSERT INTO chess_multiplayer_hands(id,owner_id,game_id,hand) VALUES ('hand','opponent','game','secret-hand')`
    );
    expect(await boards()).toEqual([]);
    await db.run(sql`UPDATE chess_multiplayer_players SET deleted_at=NULL`);
    expect(await boards()).toHaveLength(1);
    await db.run(sql`UPDATE chess_multiplayer_games SET stakes='rated'`);
    expect(await boards()).toEqual([]);
    await db.run(
      sql`INSERT INTO friends_friendships(id,user_low,user_high) VALUES ('friend',${HOST},'watcher')`
    );
    expect(await boards()).toHaveLength(1);
    await db.run(
      sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('block','opponent','watcher')`
    );
    expect(await boards()).toEqual([]);
    await db.run(sql`UPDATE friends_blocks SET deleted_at=${TOMBSTONE}`);
    await db.run(
      sql`INSERT INTO profile_privacy_settings(id,owner_id,presence_visibility) VALUES ('ps',${HOST},'nobody')`
    );
    expect(await boards()).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
