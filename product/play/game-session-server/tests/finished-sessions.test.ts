import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  createTurnGames,
  type GameRules,
  type RegisteredGame,
} from '@platform/turn-game-shared/game-rules';
import { MATCH_HISTORY_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  eraseFinishedSessions,
  KEPT_SESSIONS_AT_ONCE,
  keptSessionOf,
} from '@product/game-session-app-module-shared/finished-sessions';
import {
  FINISHED_SESSIONS_PAGE,
  FINISHED_SESSIONS_START,
  FINISHED_SESSIONS_TOPIC_MAP,
  finishedSessionsQuery,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import {
  type NoteGameSessionSeats,
  noteGameSessionSeatsMutation,
} from '@product/game-session-app-module-shared/game-session-seats';
import {
  finishedSessions,
  GAME_SESSION_SEATS_TABLES,
} from '@product/game-session-app-module-shared/tables';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  gameSessionSeatedPeople,
  gameSessionUnderWay,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';

const NOW = Date.parse('2026-12-28T12:00:00.000Z');
const SPACE = 'space';

function game(id: string, cooperative = false): RegisteredGame {
  const rules: GameRules = {
    id,
    recognizes: (position) => position === `${id}:end`,
    cooperative: () => cooperative,
    initial: () => `${id}:end`,
    play: () => null,
    replay: () => '',
    legal: () => [],
    canWin: () => false,
    moves: () => [],
  };
  return { rules, capabilities: {} };
}

const RULES = createTurnGames([game('race'), game('rescue', true)]);

type Seats = Partial<Record<'white' | 'black' | 'red' | 'blue', string>>;

function finished(
  id: string,
  seats: Seats,
  over: Partial<GameSession> = {}
): GameSession {
  const sides = (['white', 'black', 'red', 'blue'] as const).slice(
    0,
    Math.max(2, Object.keys(seats).length)
  );
  const base = newGameSession({
    id,
    creator: seats.white ?? 'alice',
    position: 'race:end',
    sides,
  });
  const seated = Object.fromEntries(
    sides.map((side) => [
      side,
      seats[side] === undefined || seats[side] === 'bot'
        ? { kind: 'bot', person: '' }
        : { kind: 'person', person: seats[side] },
    ])
  );
  return {
    ...base,
    ...seated,
    status: 'completed',
    startedAt: NOW - 60_000,
    endedAt: NOW,
    moves: [{ uci: 'go', san: 'Go' }],
    outcome: 'white wins by finish',
    ...over,
  };
}

function unavailable(): never {
  throw new Error('keeping a game only reads the space');
}

function env(actorId: string, room: GameSessions | null): MutationEnv {
  return {
    actorId,
    deviceId: 'device',
    accountId: actorId,
    isAnon: false,
    now: () => new Date(NOW),
    createId: () => 'created',
    ...(room === null
      ? {}
      : {
          serverNow: () => new Date(NOW),
          turnGames: RULES,
          rooms: {
            read: async (topic: string) =>
              topic === `space:${SPACE}` ? GameSessionsAttr(room) : {},
            hasAuthority: unavailable,
            setAvailability: unavailable,
            send: unavailable,
            disconnect: unavailable,
            sendAndDisconnect: unavailable,
            eraseIdentity: unavailable,
          },
        }),
  };
}

async function withDb(run: (db: SqlClient) => Promise<void>): Promise<void> {
  const db = await openConformanceDb([
    ...GAME_SESSION_SEATS_TABLES,
    finishedSessions,
    ...MATCH_HISTORY_TABLES,
  ]);
  try {
    await run(db);
  } finally {
    await db.disconnect();
  }
}

async function send(
  db: SqlClient,
  actor: MutationEnv,
  args: NoteGameSessionSeats
): Promise<readonly Record<string, unknown>[]> {
  const { tx, getCapture } = wrapMutationDb(db, actor);
  await noteGameSessionSeatsMutation.run({ tx, env: actor }, args);
  return getCapture().images['game_finished_sessions'] ?? [];
}

function noteOfAnOlderApp(room: GameSessions): NoteGameSessionSeats {
  const game = room.current ?? room.history.at(-1);
  if (game === undefined)
    throw new Error('the room has no game session to note');
  const underWay = gameSessionUnderWay(room);
  return {
    spaceId: SPACE,
    gameSessionId: game.id,
    people: underWay ? gameSessionSeatedPeople(game) : [],
    underWay,
  };
}

function note(db: SqlClient, room: GameSessions, actorId = 'alice') {
  return send(db, env(actorId, room), noteOfAnOlderApp(room));
}

const kept = (db: SqlClient) =>
  db.query(
    sql<{
      readonly id: string;
      readonly game_id: string;
      readonly outcome: string;
      readonly winners: string | null;
    }>`SELECT id, game_id, outcome, winners FROM game_finished_sessions ORDER BY id`
  );

const WON = finished('won', { white: 'alice', black: 'bob' });

test('a finished game session between two people is kept once for both, however often it is noted', () =>
  withDb(async (db) => {
    const [row] = await note(db, { current: WON, history: [] });
    expect(row).toMatchObject({
      id: 'space:won',
      game_id: 'race',
      white_id: 'alice',
      black_id: 'bob',
      outcome: 'white',
      started_at: new Date(NOW - 60_000).toISOString(),
      ended_at: new Date(NOW).toISOString(),
    });
    expect(
      FINISHED_SESSIONS_TOPIC_MAP.game_finished_sessions.topics(row ?? {})
    ).toEqual(['user:alice', 'user:bob']);
    expect(await note(db, { current: WON, history: [] }, 'bob')).toEqual([]);
    expect(await note(db, { current: null, history: [WON] })).toEqual([]);
    expect(await kept(db)).toHaveLength(1);
  }));

test('conflicting retries and duplicate session IDs cannot rewrite a result', () =>
  withDb(async (db) => {
    const changed = { ...WON, moves: [{ uci: 'other', san: 'Other' }] };
    await expect(
      note(db, { current: changed, history: [WON] })
    ).rejects.toThrow('Conflicting');
    expect(await kept(db)).toEqual([]);
    await note(db, { current: WON, history: [] });
    await expect(note(db, { current: changed, history: [] })).rejects.toThrow(
      'Conflicting'
    );
    expect((await read(db, 'alice')).map(keptSessionOf)).toEqual([WON]);
  }));

test('a finished game session that never noted its start is kept as starting when it ended', () =>
  withDb(async (db) => {
    const [row] = await note(db, {
      current: { ...WON, startedAt: null },
      history: [],
    });
    expect(row?.['started_at']).toBe(new Date(NOW).toISOString());
  }));

test('starting the next game keeps every earlier game the space still holds', () =>
  withDb(async (db) => {
    const next: GameSession = { ...WON, id: 'next', status: 'active' };
    await note(db, {
      current: next,
      history: [
        finished('first', { white: 'alice', black: 'bob' }),
        finished('second', { white: 'bob', black: 'alice' }),
      ],
    });
    expect((await kept(db)).map((row) => row.id)).toEqual([
      'space:first',
      'space:second',
    ]);
  }));

test('a long history is kept over several notes, newest games first', () =>
  withDb(async (db) => {
    const total = KEPT_SESSIONS_AT_ONCE + 3;
    const history = Array.from({ length: total }, (_, index) =>
      finished(`game-${String(index).padStart(3, '0')}`, {
        white: 'alice',
        black: 'bob',
      })
    );
    const first = await note(db, { current: null, history });
    expect(first).toHaveLength(KEPT_SESSIONS_AT_ONCE);
    expect(first.map((row) => row['id'])).not.toContain('space:game-000');
    await note(db, { current: null, history });
    expect(await kept(db)).toHaveLength(total);
  }));

test.each([
  {
    why: 'a bot game',
    session: finished('bot', { white: 'alice', black: 'bot' }),
  },
  {
    why: 'a cancelled game',
    session: finished(
      'cancelled',
      { white: 'alice', black: 'bob' },
      { status: 'cancelled' }
    ),
  },
  {
    why: 'a game no rules recognize',
    session: finished(
      'unknown',
      { white: 'alice', black: 'bob' },
      { fen: 'gone' }
    ),
  },
  {
    why: 'a game aborted before both sides moved',
    session: finished(
      'aborted-early',
      { white: 'alice', black: 'bob' },
      { outcome: 'aborted', moves: [{ uci: 'go', san: 'Go' }] }
    ),
  },
])('$why is not kept', ({ session }) =>
  withDb(async (db) => {
    await note(db, { current: session, history: [] });
    expect(await kept(db)).toEqual([]);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM match_history`)
    ).toEqual([]);
    expect(
      await db.query(sql<{ id: string }>`SELECT id FROM match_history_spaces`)
    ).toEqual([]);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM match_history_extra_seats`
      )
    ).toEqual([]);
  })
);

test.each([
  {
    why: 'a draw is shared by everyone',
    over: { outcome: 'draw' },
    result: { outcome: 'draw', winners: null },
  },
  {
    why: 'a shared win names its winners',
    seats: { white: 'alice', black: 'bob', red: 'carol' },
    over: { outcome: 'white and red win by finish' },
    result: { outcome: 'draw', winners: 'white,red' },
  },
  {
    why: 'a game somebody left scores nobody',
    over: { outcome: 'draw', outcomeReason: 'participant withdrew' },
    result: { outcome: 'unscored', winners: null },
  },
  {
    why: 'a game a stand-in played in scores nobody',
    over: { hadStandIn: true },
    result: { outcome: 'unscored', winners: null },
  },
  {
    why: 'a game played together scores nobody',
    over: { fen: 'rescue:end' },
    result: { outcome: 'unscored', winners: null },
  },
])('$why', ({ seats, over, result }) =>
  withDb(async (db) => {
    await note(db, {
      current: finished('g', seats ?? { white: 'alice', black: 'bob' }, over),
      history: [],
    });
    expect(await kept(db)).toMatchObject([result]);
  })
);

const NEXT_UNDER_WAY: GameSessions = {
  current: { ...WON, id: 'next', status: 'active' },
  history: [WON],
};

function noteOver(
  db: SqlClient,
  gameSessionId: string,
  room: GameSessions | null
) {
  return send(db, env('alice', room), {
    spaceId: SPACE,
    gameSessionId,
    people: [],
    underWay: false,
  });
}

test('saying a game still being played is over is refused and keeps nothing', () =>
  withDb(async (db) => {
    await expect(noteOver(db, 'next', NEXT_UNDER_WAY)).rejects.toMatchObject({
      code: 'GAME_SESSION_SEATS_STALE',
    });
    expect(await kept(db)).toEqual([]);
  }));

test('a finish noted late, once the rematch is under way, still keeps the game', () =>
  withDb(async (db) => {
    await noteOver(db, 'won', NEXT_UNDER_WAY);
    expect(await kept(db)).toMatchObject([{ id: 'space:won' }]);
  }));

test('a device keeps nothing by itself: only the server reads the space', () =>
  withDb(async (db) => {
    await noteOver(db, 'won', null);
    expect(await kept(db)).toEqual([]);
  }));

async function read(
  db: SqlClient,
  actorId: string,
  gameId = 'race',
  after: Readonly<Record<string, unknown>> = FINISHED_SESSIONS_START
) {
  const answer = await runQuery(
    {
      db,
      registry: { [finishedSessionsQuery.name]: finishedSessionsQuery },
      auth: env(actorId, null),
      nextCheckpoint: () => 'checkpoint',
      onTruncated: () => {
        throw new Error('a page of kept games never runs over its limit');
      },
    },
    { name: finishedSessionsQuery.name, params: { gameId, ...after } }
  );
  if (!('tables' in answer)) throw new Error(`refused: ${answer.status}`);
  return answer.tables['game_finished_sessions'] ?? [];
}

test('only the people who played read a kept game, with every move', () =>
  withDb(async (db) => {
    await note(db, { current: WON, history: [] });
    for (const person of ['alice', 'bob'])
      expect((await read(db, person)).map((row) => keptSessionOf(row))).toEqual(
        [WON]
      );
    expect(await read(db, 'mallory')).toEqual([]);
    expect(await read(db, 'alice', 'rescue')).toEqual([]);
  }));

test('kept games are read a page at a time, newest first, and none is skipped', () =>
  withDb(async (db) => {
    const played = Array.from(
      { length: FINISHED_SESSIONS_PAGE + 5 },
      (_, index) =>
        finished(
          `game-${String(index).padStart(3, '0')}`,
          { white: 'alice', black: 'bob' },
          { endedAt: NOW - Math.floor(index / 2) * 1_000 }
        )
    );
    const notes = Math.ceil(played.length / KEPT_SESSIONS_AT_ONCE);
    for (let noted = 0; noted < notes; noted += 1)
      await note(db, { current: null, history: played });
    const newest = await read(db, 'alice');
    const last = newest.at(-1);
    const older = await read(db, 'alice', 'race', {
      beforeAt: last?.['ended_at'],
      beforeId: last?.['id'],
    });
    expect(newest).toHaveLength(FINISHED_SESSIONS_PAGE);
    expect(older).toHaveLength(5);
    expect(
      [...newest, ...older].map((row) => String(row['id'])).sort()
    ).toEqual(played.map((game) => `space:${game.id}`));
  }));

test('a kept game this version cannot read is left out rather than breaking history', () => {
  expect(keptSessionOf({ record: '{"id":' })).toBeNull();
  expect(keptSessionOf({ record: '{"id":"old"}' })).toBeNull();
  expect(keptSessionOf({ record: null })).toBeNull();
});

test('deleting a creator who left their seat preserves matching move text', () =>
  withDb(async (db) => {
    const session = { ...WON, creator: 'go' };
    await note(db, { current: session, history: [] });
    const actor = env('go', null);
    await eraseFinishedSessions({
      tx: wrapMutationDb(db, actor).tx,
      env: actor,
    });
    const rows = await read(db, 'bob');
    expect(keptSessionOf(rows[0] ?? {})).toMatchObject({
      creator: 'deleted',
      moves: WON.moves,
    });
    expect(await note(db, { current: session, history: [] })).toEqual([]);
  }));

test('deleting an account takes the person out of kept games and leaves the other player theirs', () =>
  withDb(async (db) => {
    await note(db, { current: WON, history: [] });
    const alice = env('alice', null);
    await eraseFinishedSessions({
      tx: wrapMutationDb(db, alice).tx,
      env: alice,
    });
    expect(await note(db, { current: WON, history: [] }, 'bob')).toEqual([]);
    expect(await read(db, 'alice')).toEqual([]);
    const rows = await read(db, 'bob');
    expect(JSON.stringify(rows)).not.toContain('alice');
    expect(keptSessionOf(rows[0] ?? {})).toMatchObject({
      id: 'won',
      black: { kind: 'person', person: 'bob' },
      outcome: 'white wins by finish',
    });
  }));

test('erasure preserves each opponent record across a full batch and a partial batch', () =>
  withDb(async (db) => {
    const history = Array.from(
      { length: KEPT_SESSIONS_AT_ONCE + 1 },
      (_, index) =>
        finished(
          `kept-${index}`,
          { white: 'alice', black: 'bob' },
          { endedAt: NOW - index * 1_000 }
        )
    );
    await note(db, { current: null, history });
    await note(db, { current: null, history });
    const alice = env('alice', null);
    await eraseFinishedSessions({
      tx: wrapMutationDb(db, alice).tx,
      env: alice,
    });
    const rows = await db.query(
      sql<{
        record: string;
        white_id: string;
      }>`SELECT record, white_id FROM game_finished_sessions`
    );
    expect(rows).toHaveLength(history.length);
    expect(JSON.stringify(rows)).not.toContain('alice');
    expect(rows.map((row) => keptSessionOf(row)?.id).sort()).toEqual(
      history.map((game) => game.id).sort()
    );
  }));
