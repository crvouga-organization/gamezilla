import { expect, test } from 'bun:test';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql from '@platform/sql-shared/sql';
import { publishMultiplayerFixture } from '@product/game-matchmaking-harness/multiplayer-fixtures';
import { present } from '@product/game-matchmaking-harness/present-value';
import { MultiplayerGameChanged } from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';

// regression: multiplayer-clock-fixture-room-stale
test('an eleven-second clock fixture publishes its accepted position to the match room', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, ...OUTBOX_TABLES]);
  const fen = 'opaque-position-after-two-moves';
  try {
    await db.run(sql`
      INSERT INTO chess_multiplayer_games
        (id, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, white_ms, black_ms, clock_at_ms)
      VALUES (${'game'}, ${'alice'}, ${'bob'}, ${fen}, ${'first second'}, ${2}, ${'alice'}, ${'ongoing'}, ${'2+1'}, ${11_000}, ${120_000}, ${1_000})`);
    expect(
      await publishMultiplayerFixture(db, 'game', {
        actorId: 'alice',
        accountId: 'alice',
        deviceId: '',
        isAnon: false,
        now: () => new Date(1_000),
        createId: () => 'accepted-game',
      })
    ).toEqual(['alice', 'bob']);
    const delivered = await db.query(sql<{ payload: string }>`
      SELECT payload FROM outbox_events WHERE type = ${MultiplayerGameChanged.type} AND deleted_at IS NULL`);
    expect(delivered).toHaveLength(1);
    expect(
      JSON.parse(present(delivered[0], 'delivered[0]').payload)
    ).toMatchObject({
      id: 'game',
      fen,
      revision: 2,
      white_ms: 11_000,
      black_ms: 120_000,
      clock_at_ms: 1_000,
    });
  } finally {
    await db.disconnect();
  }
});
