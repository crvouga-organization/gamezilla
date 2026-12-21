import { expect, test } from 'bun:test';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { changeMultiplayerAvailability } from '@libs/game-matchmaking-shared-ts/multiplayer-availability';
import {
  clockLeftMs,
  multiplayerDeadlineMs,
} from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { settleDueGame } from '@libs/game-matchmaking-shared-ts/settle-due-game';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { matchmakingOwners } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { GameRules } from '@pkgs/turn-game-shared-ts/game-rules';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const rules: GameRules = {
  id: 'stub',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:start',
  play: () => null,
  replay: () => 'stub:start',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};
const GAMES = createTurnGames([{ rules, capabilities: {} }]);

const DUE: MultiplayerGame = {
  id: 'game-1',
  white_id: 'white-user',
  black_id: 'black-user',
  fen: 'stub:after-two',
  pgn: '',
  revision: 2,
  turn: 'white-user',
  outcome: 'ongoing',
  reason: null,
  time_control: '1+0',
  white_ms: 1_000,
  black_ms: 60_000,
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

const TABLES = [...MULTIPLAYER_TABLES, matchmakingOwners];

// regression: matched-game-sweep-ends-a-game-twice
test('a game resigned while the sweep waited for its lock is not ended, rated or freed again', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await seedMultiplayerGame(db, DUE);
    let resignationWaiting = true;
    const writes: string[] = [];
    const text = (query: Sql<unknown>) => query.strings.join('?');
    const tx: SqlTx = {
      query: async (query) => {
        const statement = text(query);
        if (statement.includes('INSERT INTO matchmaking_owners')) {
          if (resignationWaiting)
            await db.run(sql`UPDATE chess_multiplayer_games
              SET outcome = ${'black'}, reason = ${'resignation'}, revision = ${3},
                white_rating_diff = ${-8}, black_rating_diff = ${8}
              WHERE id = ${DUE.id}`);
          resignationWaiting = false;
        } else if (
          !statement.includes('FROM chess_multiplayer_games') &&
          !statement.includes('FROM matchmaking_owners')
        )
          writes.push(statement);
        return db.query(query);
      },
      run: (query) =>
        new Promise((resolve) => {
          writes.push(text(query));
          resolve(db.run(query));
        }),
    };

    const notified = await settleDueGame(
      tx,
      { gameId: 'game-1', nowMs: 1_000, createId: () => 'id' },
      GAMES
    );

    expect(resignationWaiting).toBe(false);
    expect(notified).toEqual([]);
    expect(writes).toEqual([]);
    const rows = await db.query(sql<{ reason: string | null }>`
      SELECT reason FROM chess_multiplayer_games WHERE id = ${DUE.id}`);
    expect(rows[0]?.reason).toBe('resignation');
  } finally {
    await db.disconnect();
  }
});

// regression: obsolete-multiplayer-deadline-takes-owner-locks
test.each([
  { label: 'finished', game: { ...DUE, outcome: 'black' as const } },
  { label: 'moved to a later deadline', game: { ...DUE, white_ms: 2_000 } },
  { label: 'paused', game: { ...DUE, paused_at_ms: 500 } },
])(
  'an obsolete deadline for a game that is $label does not lock either player',
  async ({ game }) => {
    const db = await openConformanceDb(TABLES);
    try {
      await seedMultiplayerGame(db, game);
      let reads = 0;
      const writes: string[] = [];
      const tx: SqlTx = {
        query: async (query) => {
          reads++;
          return db.query(query);
        },
        run: (query) =>
          new Promise((resolve) => {
            writes.push(query.strings.join('?'));
            resolve(db.run(query));
          }),
      };
      expect(
        await settleDueGame(
          tx,
          { gameId: 'game-1', nowMs: 1_000, createId: () => 'id' },
          GAMES
        )
      ).toEqual([]);
      expect(reads).toBe(1);
      expect(writes).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
);

test('an unchanged availability transition notifies no players', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await seedMultiplayerGame(db, { ...DUE, white_ms: 60_000 });
    const notified = await changeMultiplayerAvailability(
      db,
      { gameId: DUE.id, available: true, nowMs: 500, createId: () => 'id' },
      GAMES
    );
    expect(notified).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test.each([
  { pause: 500, resume: 1500, remaining: 1000, deadline: 2500 },
  { pause: 1250, resume: 1100, remaining: 750, deadline: 2000 },
  { pause: 1250, resume: 500, remaining: 750, deadline: 2000 },
  { pause: 1500, resume: 2000, remaining: 500, deadline: 2500 },
])(
  'pausing at $pause and resuming at $resume excludes only time actually paused',
  async ({ pause, resume, remaining, deadline }) => {
    const db = await openConformanceDb(TABLES);
    try {
      await reconcileOutbox(db);
      await seedMultiplayerGame(db, { ...DUE, clock_at_ms: 1000 });
      for (const available of [false, true]) {
        const nowMs = available ? resume : pause;
        await changeMultiplayerAvailability(
          db,
          {
            gameId: DUE.id,
            available,
            nowMs,
            createId: () => String(nowMs),
          },
          GAMES
        );
        const game = await new MultiplayerGameRepository(db).byId(DUE.id);
        if (!game) throw new Error('The game was not persisted');
        expect(game.paused_at_ms).toBe(
          available ? null : Math.max(pause, 1000)
        );
        expect(clockLeftMs(game, 'white', resume)).toBe(remaining);
        expect(clockLeftMs(game, 'black', resume)).toBe(60_000);
        expect(multiplayerDeadlineMs(game)).toBe(available ? deadline : null);
        expect(clockLeftMs(game, 'white', deadline - 1)).toBe(
          available ? 1 : remaining
        );
        expect(clockLeftMs(game, 'white', deadline)).toBe(
          available ? 0 : remaining
        );
      }
    } finally {
      await db.disconnect();
    }
  }
);
