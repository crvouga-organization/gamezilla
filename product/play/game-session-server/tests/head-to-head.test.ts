import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk } from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { headToHead } from '@product/game-matchmaking-shared/profile-match-queries';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { createMatchControlCatalog } from '@product/game-session-server/match-control-catalog';
import {
  lazyProfileMatchRunners,
  profileMatchRunners,
} from '@product/game-session-server/profile-match-runners';
import {
  MATCH_HISTORY_META,
  META_CODES,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';
import { openConformanceDb } from '@product/permissions-shared/world';

const NOTICE = { side: () => '', ending: () => undefined };

function game(id: string): RegisteredGame {
  const rules: GameRules = {
    id,
    recognizes: (position) => position === id,
    initial: () => id,
    play: () => null,
    replay: () => '',
    legal: () => [],
    canWin: () => false,
    moves: () => [],
  };
  return {
    rules,
    capabilities: {
      matchmaking: { namespace: `${id}/`, notice: NOTICE },
      history: { record: () => '' },
    },
  };
}

const RULES = createTurnGames([game('race'), game('tiles')]);

type Table = readonly [string, string, string?, string?];
type Ending = {
  readonly at: string;
  readonly seats: Table;
  readonly outcome: string;
  readonly winners?: string;
};

async function withDb(run: (db: SqlClient) => Promise<void>): Promise<void> {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...MULTIPLAYER_TABLES,
    finishedSessions,
  ]);
  try {
    await run(db);
  } finally {
    await db.disconnect();
  }
}

async function matched(
  db: SqlClient,
  id: string,
  { at, seats, outcome, winners }: Ending,
  over: { readonly control?: string | null; readonly deletedAt?: string } = {}
) {
  const [white, black, red, blue] = seats;
  await db.run(sql`INSERT INTO chess_multiplayer_games
    (id, created_at, fen, time_control, white_id, black_id, red_id, blue_id, outcome, winners, deleted_at)
    VALUES ${bulk([
      [
        id,
        at,
        'race',
        over.control === undefined ? 'race/play' : over.control,
        white,
        black,
        red ?? null,
        blue ?? null,
        outcome,
        winners ?? null,
        over.deletedAt ?? null,
      ],
    ])}`);
}

async function kept(
  db: SqlClient,
  id: string,
  gameId: string,
  { at, seats, outcome, winners }: Ending
) {
  const [white, black, red, blue] = seats;
  await db.run(sql`INSERT INTO game_finished_sessions
    (id, space_id, game_id, white_id, black_id, red_id, blue_id, outcome, winners, ended_at)
    VALUES ${bulk([
      [
        id,
        'space',
        gameId,
        white,
        black,
        red ?? null,
        blue ?? null,
        outcome,
        winners ?? null,
        at,
      ],
    ])}`);
}

function runnerOf(runners: ReturnType<typeof profileMatchRunners>) {
  const runner = runners.find((each) => each.contract.name === headToHead.name);
  if (runner === undefined) throw new Error('no head-to-head runner');
  return runner;
}

async function between(
  db: SqlClient,
  me: string,
  userId: string,
  runners = profileMatchRunners(RULES)
) {
  const output = await runnerOf(runners).run(
    {
      db: {
        query: (each) => db.query(sql<Record<string, unknown>>`${each}`),
      },
      env: {
        actorId: me,
        deviceId: 'device',
        accountId: me,
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { userId }
  );
  return headToHead.result['~standard'].validate(output);
}

test('friend games and matched games add up to one record, game by game', () =>
  withDb(async (db) => {
    await matched(db, 'm1', {
      at: '2026-12-01',
      seats: ['ada', 'ben'],
      outcome: 'white',
    });
    await matched(db, 'm2', {
      at: '2026-12-02',
      seats: ['ben', 'ada'],
      outcome: 'white',
    });
    await kept(db, 's1', 'tiles', {
      at: '2026-12-03',
      seats: ['ben', 'ada'],
      outcome: 'black',
    });
    await kept(db, 's2', 'tiles', {
      at: '2026-12-05',
      seats: ['ada', 'ben'],
      outcome: 'draw',
    });
    await kept(db, 's3', 'tiles', {
      at: '2026-12-04',
      seats: ['ada', 'ben'],
      outcome: 'white',
    });
    expect(await between(db, 'ada', 'ben')).toEqual({
      value: {
        countedUntil: '2026-12-05T00:00:00.000Z',
        games: [
          { gameId: 'tiles', played: 3, won: 2, lost: 0, drawn: 1 },
          { gameId: 'race', played: 2, won: 1, lost: 1, drawn: 0 },
        ],
      },
    });
    expect(await between(db, 'ben', 'ada')).toEqual({
      value: {
        countedUntil: '2026-12-05T00:00:00.000Z',
        games: [
          { gameId: 'tiles', played: 3, won: 0, lost: 2, drawn: 1 },
          { gameId: 'race', played: 2, won: 1, lost: 1, drawn: 0 },
        ],
      },
    });
  }));

test.each([
  {
    why: 'one of the two shared the win',
    outcome: 'draw',
    winners: 'white,red',
    counts: { won: 1, lost: 0, drawn: 0 },
  },
  {
    why: 'both shared the win',
    outcome: 'draw',
    winners: 'white,black',
    counts: { won: 0, lost: 0, drawn: 1 },
  },
  {
    why: 'somebody else won',
    outcome: 'red',
    counts: { won: 0, lost: 0, drawn: 0 },
  },
  {
    why: 'nobody was scored',
    outcome: 'unscored',
    counts: { won: 0, lost: 0, drawn: 0 },
  },
])('at a table of three, $why', ({ outcome, winners, counts }) =>
  withDb(async (db) => {
    await kept(db, 's', 'tiles', {
      at: '2026-12-01',
      seats: ['ada', 'ben', 'cleo'],
      outcome,
      ...(winners === undefined ? {} : { winners }),
    });
    expect(await between(db, 'ada', 'ben')).toMatchObject({
      value: { games: [{ gameId: 'tiles', played: 1, ...counts }] },
    });
  })
);

test('only finished games the two played together count', () =>
  withDb(async (db) => {
    const won = { at: '2026-12-01', outcome: 'white' } as const;
    await matched(db, 'other', { ...won, seats: ['ada', 'cleo'] });
    await kept(db, 'watched', 'tiles', { ...won, seats: ['ben', 'cleo'] });
    await matched(db, 'aborted', {
      ...won,
      outcome: 'aborted',
      seats: ['ada', 'ben'],
    });
    await matched(db, 'ongoing', {
      ...won,
      outcome: 'ongoing',
      seats: ['ada', 'ben'],
    });
    await matched(
      db,
      'removed',
      { ...won, seats: ['ada', 'ben'] },
      { deletedAt: '2026-12-02' }
    );
    const nothing = { value: { countedUntil: null, games: [] } };
    expect(await between(db, 'ada', 'ben')).toEqual(nothing);
    expect(await between(db, 'ada', 'ada')).toEqual(nothing);
  }));

test('a server still loading the games names them from the clock choice, and loads rules only for old games', () =>
  withDb(async (db) => {
    let loads = 0;
    const lazy = lazyProfileMatchRunners({
      catalog: createMatchControlCatalog([{ id: 'race', namespace: 'race/' }]),
      loadRules: async () => {
        loads += 1;
        return RULES;
      },
    });
    const won: Ending = {
      at: '2026-12-01',
      seats: ['ada', 'ben'],
      outcome: 'white',
    };
    await matched(db, 'new', won);
    await kept(db, 's', 'tiles', won);
    expect(await between(db, 'ada', 'ben', lazy)).toMatchObject({
      value: { games: [{ gameId: 'race' }, { gameId: 'tiles' }] },
    });
    expect(loads).toBe(0);
    await matched(db, 'old', won, { control: null });
    expect(await between(db, 'ada', 'ben', lazy)).toMatchObject({
      value: { games: [{ gameId: 'race', played: 2 }, { gameId: 'tiles' }] },
    });
    expect(loads).toBe(1);
  }));

test('blocking hides compact history and its timestamp from both players in any seat', () =>
  withDb(async (db) => {
    const meta = MATCH_HISTORY_META.pack({
      codecVersion: 1,
      gameKind: 'quoridor-four',
      timeControlId: 0,
      outcome: 'white',
      reasonCode: META_CODES.reason('completed'),
      flags: META_FLAG.hasExtraSeats,
    });
    await db.run(sql`INSERT INTO match_history
      (id, created_at, white_id, black_id, meta, payload)
      VALUES ('compact','2026-12-01','ada','ben',${meta},'')`);
    await db.run(sql`INSERT INTO match_history_extra_seats
      (id, match_id, owner_id, seat, ended_at)
      VALUES ('red','compact','cleo',2,'2026-12-01'),
             ('blue','compact','dan',3,'2026-12-01')`);
    const pairs = [
      ['ada', 'cleo'],
      ['cleo', 'ada'],
      ['ben', 'dan'],
      ['dan', 'ben'],
    ] as const;
    for (const [one, other] of pairs)
      expect(await between(db, one, other)).toMatchObject({
        value: { games: [{ gameId: 'quoridor-four', played: 1 }] },
      });
    await db.run(sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id)
      VALUES ('a','ada','cleo'),('b','dan','ben')`);
    for (const [one, other] of pairs)
      expect(await between(db, one, other)).toEqual({
        value: { games: [], countedUntil: null },
      });
  }));

test('a saved opponent id cannot retrieve head-to-head results across a block', () =>
  withDb(async (db) => {
    const played: Ending = {
      at: '2026-12-01',
      seats: ['ada', 'ben'],
      outcome: 'white',
    };
    await matched(db, 'old', played);
    await kept(db, 'kept', 'tiles', played);
    await db.run(
      sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('block','ada','ben')`
    );
    for (const [one, other] of [
      ['ada', 'ben'],
      ['ben', 'ada'],
    ] as const)
      expect(await between(db, one, other)).toMatchObject({
        value: { games: [] },
      });
    await db.run(
      sql`UPDATE friends_blocks SET deleted_at='2026-12-02' WHERE id='block'`
    );
    expect(await between(db, 'ada', 'ben')).toMatchObject({
      value: { games: [{ gameId: 'race' }, { gameId: 'tiles' }] },
    });
  }));
