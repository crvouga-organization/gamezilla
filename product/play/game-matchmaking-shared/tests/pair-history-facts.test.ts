import { expect, test } from 'bun:test';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';
import { seedMultiplayerGame } from './seed-multiplayer-game';

test('reading two histories together preserves unfinished counts and completed colour balances', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    const rows = [
      { white_id: 'alice', black_id: 'bob', outcome: 'white' },
      { white_id: 'bob', black_id: 'alice', outcome: 'draw' },
      { white_id: 'alice', black_id: 'carol', outcome: 'aborted' },
      { white_id: 'bob', black_id: 'dave', outcome: 'ongoing' },
      { white_id: 'carol', black_id: 'dave', outcome: 'black' },
      { white_id: 'alice', black_id: 'dave', outcome: 'ongoing' },
    ] as const;
    for (const [index, row] of rows.entries())
      await seedMultiplayerGame(db, { id: `game-${index}`, ...row });
    let reads = 0;
    let colourSql = '';
    const tx: SqlTx = {
      query: (query) => {
        reads++;
        if (query.sql.includes('SUM(')) colourSql = query.sql;
        return db.query(query);
      },
      run: async () => {
        throw new Error('history reads must not write');
      },
    };
    const facts = await new MultiplayerGameRepository(tx).matchmakingFacts([
      'alice',
      'bob',
      'carol',
    ]);
    expect([...facts]).toEqual([
      ['alice', { unfinished: 1, colourBalance: 0 }],
      ['bob', { unfinished: 1, colourBalance: 0 }],
      ['carol', { unfinished: 0, colourBalance: 1 }],
    ]);
    expect(reads).toBe(2);
    expect(colourSql).not.toContain('ROW_NUMBER');
    expect(colourSql.match(/ORDER BY created_at DESC LIMIT/g)).toHaveLength(6);
  } finally {
    await db.disconnect();
  }
});
