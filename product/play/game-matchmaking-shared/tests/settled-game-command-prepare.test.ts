import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { readAndPrepareEnd } from '@product/match-history-shared/match-history-archive';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { createEndedRoomStub, openFixture } from './game-command-fixture';

test('a move after the end is prepared from the archived position when the settled row keeps none', async () => {
  const { db, env } = await openFixture('casual');
  try {
    const { rooms } = createEndedRoomStub(env.actorId, () => false);
    const nowIso = env.now().toISOString();
    const [ended] = await db.query(sql<MultiplayerGame>`
      SELECT * FROM chess_multiplayer_games WHERE id = ${'game-1'}`);
    if (ended === undefined) throw new Error('the fixture seeds game-1');
    const end = await readAndPrepareEnd(
      db,
      {
        ...ended,
        fen: 'stub:1',
        pgn: '1. e4',
        revision: 1,
        outcome: 'white',
        reason: 'checkmate',
      },
      {
        turnTime: undefined,
        isDaily: false,
        stakes: 'casual',
        nowMs: CASE_NOW_MS,
        toClocks: () => undefined,
      }
    );
    expect(end.compaction.fen).toBe(true);
    await end.archive();
    await db.run(sql`
      UPDATE chess_multiplayer_games
         SET fen = ${''}, pgn = ${''}, reason = ${''}, outcome = ${'white'},
             revision = ${1}, turn = ${''}, updated_at = ${nowIso}
       WHERE id = ${'game-1'}`);
    const args = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'after-victory',
      revision: 1,
      uci: 'e2e4',
    };
    expect(
      await playMultiplayerMoveMutation.prepare?.(
        { tx: db, env: { ...env, rooms } },
        args
      )
    ).toBeDefined();
  } finally {
    await db.disconnect();
  }
});
