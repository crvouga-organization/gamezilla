import { expect, test } from 'bun:test';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { type Sql } from '@platform/sql-shared/sql';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_GAME_KEY,
  MultiplayerGameChanged,
} from '@product/game-matchmaking-shared/match-room';
import {
  clockLeftMs,
  multiplayerDeadlineMs,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import {
  MultiplayerDeadline,
  scheduleMultiplayerDeadline,
} from '@product/game-matchmaking-shared/multiplayer-deadline';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { changeMultiplayerAvailability } from '@product/game-matchmaking-upkeep-shared/multiplayer-availability';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@product/game-matchmaking-upkeep-shared/settle-due-game';
import { openConformanceDb } from '@product/permissions-shared/world';
import { seedDueGame } from './seed-due-game';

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
  pgn: 'one two',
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
    await seedDueGame(db, DUE);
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
      run: async (query) => {
        writes.push(text(query));
        return db.run(query);
      },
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
      await seedDueGame(db, game);
      let reads = 0;
      const writes: string[] = [];
      const tx: SqlTx = {
        query: (query) => {
          reads++;
          return db.query(query);
        },
        run: async (query) => {
          writes.push(query.strings.join('?'));
          return db.run(query);
        },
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

function roomHolding(game: MultiplayerGame): RoomServicePort {
  const state = { [MATCH_GAME_KEY]: game };
  return {
    read: async () => state,
    send: async () => ({ ok: true, state }),
    hasAuthority: async () => true,
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state }),
    eraseIdentity: async () => {},
  };
}

function trackSqlStatements(db: SqlTx) {
  const statements: string[] = [];
  const tx: SqlTx = {
    query: (query) => {
      statements.push(query.strings.join('?'));
      return db.query(query);
    },
    run: (query) => {
      statements.push(query.strings.join('?'));
      return db.run(query);
    },
  };
  return { statements, tx };
}

test('an ongoing move in the match room is rescheduled without saving mid-game until its clock runs out', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await reconcileOutbox(db);
    await seedDueGame(db, DUE);
    const played: MultiplayerGame = {
      ...DUE,
      fen: 'stub:after-three',
      pgn: '3',
      revision: 3,
      turn: DUE.black_id,
      clock_at_ms: 900,
    };
    let ids = 0;
    const settle = (nowMs: number, tx: SqlTx = db) =>
      settleDueGame(
        tx,
        { gameId: DUE.id, nowMs, createId: () => `id-${String((ids += 1))}` },
        GAMES,
        roomHolding(played)
      );
    const { statements, tx: trackedTx } = trackSqlStatements(db);
    const saved = () => new MultiplayerGameRepository(db).byId(DUE.id);
    expect(await settle(1_000, trackedTx)).toEqual([]);
    expect(await saved()).toMatchObject({ revision: 2, outcome: 'ongoing' });
    expect(
      statements.filter((stmt) =>
        stmt.includes('UPDATE chess_multiplayer_games')
      )
    ).toEqual([]);
    expect(
      statements.filter((stmt) => stmt.includes('matchmaking_owners'))
    ).toEqual([]);
    const outbox = await db.query(
      sql<{ type: string; available_at: string }>`
        SELECT type, available_at FROM outbox_events ORDER BY available_at`
    );
    expect(
      outbox.filter((row) => row.type === MultiplayerGameChanged.type)
    ).toEqual([]);
    expect(
      outbox
        .filter((row) => row.type === MultiplayerDeadline.type)
        .map((row) => Date.parse(row.available_at))
    ).toEqual([60_900]);
    expect(await settle(60_900)).toEqual([DUE.white_id, DUE.black_id]);
    expect(await saved()).toMatchObject({
      outcome: 'white',
      reason: 'timeout',
      revision: 3,
      pgn: '3',
    });
  } finally {
    await db.disconnect();
  }
});

test('prepareSettleDueGame reschedules ongoing DO-authoritative games with zero writes, locks or echo', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await reconcileOutbox(db);
    await seedDueGame(db, DUE);
    const played: MultiplayerGame = {
      ...DUE,
      fen: 'stub:after-three',
      pgn: '3',
      revision: 3,
      turn: DUE.black_id,
      clock_at_ms: 900,
    };
    const prepared = await prepareSettleDueGame(
      db,
      { gameId: DUE.id, nowMs: 1_000 },
      GAMES,
      roomHolding(played)
    );
    expect(prepared).toMatchObject({ kind: 'reschedule', game: played });
    const { statements, tx } = trackSqlStatements(db);
    const notified = await settleDueGame(
      tx,
      { gameId: DUE.id, nowMs: 1_000, createId: () => 'id-1', prepared },
      GAMES,
      roomHolding(played)
    );
    expect(notified).toEqual([]);
    expect(
      statements.filter(
        (s) =>
          s.includes('chess_multiplayer_games') ||
          s.includes('matchmaking_owners')
      )
    ).toEqual([]);
    const outbox = await db.query(
      sql<{ type: string; available_at: string }>`
        SELECT type, available_at FROM outbox_events`
    );
    expect(outbox.map((r) => [r.type, Date.parse(r.available_at)])).toEqual([
      [MultiplayerDeadline.type, 60_900],
    ]);
    const expired = await prepareSettleDueGame(
      db,
      { gameId: DUE.id, nowMs: 60_900 },
      GAMES,
      roomHolding(played)
    );
    expect(expired).toMatchObject({
      kind: 'room-synced',
      accepted: played,
      simulation: false,
    });
  } finally {
    await db.disconnect();
  }
});

test('prepareSettleDueGame reschedules paused ongoing games with zero tx statements', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await seedDueGame(db, DUE);
    const paused: MultiplayerGame = { ...DUE, paused_at_ms: 950 };
    const prepared = await prepareSettleDueGame(
      db,
      { gameId: DUE.id, nowMs: 1_000 },
      GAMES,
      roomHolding(paused)
    );
    expect(prepared).toMatchObject({ kind: 'reschedule', game: paused });
    const pausedSql = trackSqlStatements(db);
    expect(
      await settleDueGame(
        pausedSql.tx,
        { gameId: DUE.id, nowMs: 1_000, createId: () => 'id-2', prepared },
        GAMES,
        roomHolding(paused)
      )
    ).toEqual([]);
    expect(pausedSql.statements).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('prepareSettleDueGame does not reschedule when the room service refuses with 503 for a missing tail', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await reconcileOutbox(db);
    await seedDueGame(db, DUE);
    const missingTailRoom: RoomServicePort = {
      ...roomHolding(DUE),
      read: async () => {
        throw new Error('Room service refused 503');
      },
      send: async () => {
        throw new Error('Room service refused 503');
      },
    };
    await expect(
      prepareSettleDueGame(
        db,
        { gameId: DUE.id, nowMs: 1_000 },
        GAMES,
        missingTailRoom
      )
    ).rejects.toThrow('Room service refused 503');
    const outbox = await db.query(
      sql<{ type: string }>`SELECT type FROM outbox_events`
    );
    expect(outbox).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('a game that everybody left ends when the time is used up, although the saved game waits for a side with more time', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await reconcileOutbox(db);
    const waiting = { ...DUE, white_ms: 600_000, black_ms: 90_000 };
    await seedDueGame(db, waiting);
    await scheduleMultiplayerDeadline(db, waiting, 0);
    const played: MultiplayerGame = {
      ...waiting,
      fen: 'stub:after-three',
      pgn: '3',
      revision: 3,
      turn: DUE.black_id,
      white_ms: 599_000,
      clock_at_ms: 1_000,
    };
    const looks: number[] = [];
    const nextLookMs = async (): Promise<number> => {
      const rows = await db.query(
        sql<{ available_at: string }>`SELECT available_at FROM outbox_events
          WHERE type = ${MultiplayerDeadline.type} ORDER BY available_at`
      );
      const next = rows
        .map((row) => Date.parse(row.available_at))
        .find((atMs) => atMs > (looks.at(-1) ?? 0));
      return next ?? Number.NaN;
    };
    let ids = 0;
    for (const _ of [1, 2]) {
      const nowMs = await nextLookMs();
      looks.push(nowMs);
      await settleDueGame(
        db,
        { gameId: DUE.id, nowMs, createId: () => `id-${String((ids += 1))}` },
        GAMES,
        roomHolding(played)
      );
    }
    expect(looks).toEqual([90_000, 91_000]);
    expect(await new MultiplayerGameRepository(db).byId(DUE.id)).toMatchObject({
      outcome: 'white',
      reason: 'timeout',
      revision: 3,
    });
  } finally {
    await db.disconnect();
  }
});

test('a game no match room decides still ends when its saved clock runs out', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await reconcileOutbox(db);
    await seedDueGame(db, DUE);
    let ids = 0;
    const notified = await settleDueGame(
      db,
      {
        gameId: DUE.id,
        nowMs: 1_000,
        createId: () => `id-${String((ids += 1))}`,
      },
      GAMES
    );
    expect(notified).toEqual([DUE.white_id, DUE.black_id]);
    expect(await new MultiplayerGameRepository(db).byId(DUE.id)).toMatchObject({
      outcome: 'black',
    });
  } finally {
    await db.disconnect();
  }
});

test('an unchanged availability transition notifies no players', async () => {
  const db = await openConformanceDb(TABLES);
  try {
    await seedDueGame(db, { ...DUE, white_ms: 60_000 });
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
      await seedDueGame(db, { ...DUE, clock_at_ms: 1000 });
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
