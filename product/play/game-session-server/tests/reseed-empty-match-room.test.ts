import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { reseedEmptyMatchRoom } from '@product/game-session-server/multiplayer-room-server';
import {
  GAMES,
  NOW_MS,
  openRoomDb,
  recordingRooms,
} from './opponent-search-fixture';

test('reseedEmptyMatchRoom re-seeds an ongoing match and skips finished matches', async () => {
  const db = await openRoomDb();
  try {
    let nextId = 0;
    const createId = () => `generated-${++nextId}`;
    await db.transaction((tx) =>
      createMultiplayerGame(
        tx,
        {
          id: 'empty-ongoing',
          whiteId: 'alice',
          blackId: 'bob',
          timeControl: '5+0',
          rematchOf: null,
          nowMs: NOW_MS,
          createId,
        },
        GAMES
      )
    );
    const sent: Array<{ readonly topic: string; readonly commandId: string }> =
      [];
    const reseed = reseedEmptyMatchRoom({
      ...recordingRooms([]),
      send: async (topic, commandId) => {
        sent.push({ topic, commandId });
        return { ok: true, state: {}, isFirst: true };
      },
    });
    const actor = { memberId: 'alice', deviceId: 'dev-1', accountId: 'alice' };
    await reseed({
      db,
      topic: matchRoomTopic('empty-ongoing'),
      actor,
      grants: [],
      nowMs: NOW_MS,
    });
    expect(sent).toEqual([
      {
        topic: matchRoomTopic('empty-ongoing'),
        commandId: 'match:empty-ongoing:initial',
      },
    ]);

    await db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = 'white' WHERE id = 'empty-ongoing'`
    );
    await reseed({
      db,
      topic: matchRoomTopic('empty-ongoing'),
      actor,
      grants: [],
      nowMs: NOW_MS,
    });
    expect(sent).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});
