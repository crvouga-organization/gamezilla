import { expect, test } from 'bun:test';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { rateFinishedGame } from '@libs/game-matchmaking-shared-ts/rate-finished-game';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';

const FINISHED: MultiplayerGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'stub:0',
  pgn: '',
  revision: 3,
  turn: '',
  outcome: 'white',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: 0,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

test('rating a finished game writes both players in one round trip', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    let inFlight = 0;
    let waves = 0;
    const writeWaves: number[] = [];
    const track = async <T>(text: string, work: () => Promise<T>) => {
      if (inFlight === 0) waves += 1;
      if (text.includes('INSERT INTO chess_multiplayer_ratings'))
        writeWaves.push(waves);
      inFlight += 1;
      await Promise.resolve();
      await Promise.resolve();
      try {
        return await work();
      } finally {
        inFlight -= 1;
      }
    };
    const tx: SqlTx = {
      query: (q) => track(q.sql, () => db.query(q)),
      run: (q) => track(q.sql, () => db.run(q)),
    };

    const rated = await rateFinishedGame(tx, FINISHED, 1_000);

    expect(writeWaves).toHaveLength(2);
    expect(new Set(writeWaves).size).toBe(1);
    expect(rated.white_rating_diff).toBeGreaterThan(0);
    expect(rated.black_rating_diff).toBeLessThan(0);
    const stored = await db.query(
      sql<{
        owner_id: string;
      }>`SELECT owner_id FROM chess_multiplayer_ratings ORDER BY owner_id`
    );
    expect(stored.map((row) => row.owner_id)).toEqual(['alice', 'bob']);
  } finally {
    await db.disconnect();
  }
});
