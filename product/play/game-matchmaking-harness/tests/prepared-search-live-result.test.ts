import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { openSearch, request } from './prepared-opponent-search-fixture';

type Fixture = Awaited<ReturnType<typeof openSearch>>;
const id = 'recent-match';

async function previousMatch(f: Fixture) {
  const actor = f.env.actorId;
  await f.db.run(sql`
    INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, fen, pgn, revision, turn, outcome, time_control, stakes, created_at)
    VALUES (${id}, ${actor}, 'bob', 'counter:0', '', 1, ${actor}, 'ongoing',
      'counter/5+0', 'casual', ${f.env.now().toISOString()})`);
  await f.db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${actor}, NULL, ${false}), ('bob', NULL, ${false})`);
  return {
    id,
    white_id: actor,
    black_id: 'bob',
    fen: 'counter:0',
    pgn: '',
    revision: 2,
    turn: '',
    outcome: 'white',
    reason: 'resignation',
    paused_at_ms: null,
    time_control: 'counter/5+0',
    stakes: 'casual',
  } as const;
}

function withResult(f: Fixture, current: MatchRoomGame) {
  const state = { [MATCH_GAME_KEY]: current };
  const commands: string[] = [];
  const rooms: NonNullable<MutationEnv['rooms']> = {
    async read(topic) {
      expect(topic).toBe(matchRoomTopic(id));
      return state;
    },
    async send(topic) {
      commands.push(topic);
      return { ok: true, state };
    },
    hasAuthority: async () => false,
    setAvailability: async () => undefined,
    disconnect: async () => undefined,
    sendAndDisconnect: async () => {
      throw new Error('Unexpected disconnect');
    },
    eraseIdentity: async () => undefined,
  };
  return { commands, env: { ...f.env, rooms } };
}

const next = {
  gameId: id,
  requestId: request.requestId,
  spaceControl: request.spaceControl,
  stakes: 'casual',
} as const;
const prepare = { ...next, phase: 'prepare' } as const;
const activate = { ...next, phase: 'activate' } as const;

async function stored(f: Fixture) {
  return f.db.query(sql<{ outcome: string; revision: number }>`
    SELECT outcome, revision FROM chess_multiplayer_games WHERE id = ${id}`);
}

for (const result of [
  { revision: 1, outcome: 'white', reason: 'resignation' },
  { revision: 2, outcome: 'draw', reason: 'agreement' },
  { revision: 2, outcome: 'aborted', reason: 'abort' },
] as const) {
  test(`New opponent after ${result.reason} waits for activation to persist the result`, async () => {
    await using f = await openSearch();
    const { env, commands } = withResult(f, {
      ...(await previousMatch(f)),
      ...result,
    });
    expect(await f.run(search, prepare, env)).toEqual(['matchmaking_requests']);
    expect(await stored(f)).toEqual([{ revision: 1, outcome: 'ongoing' }]);
    expect(commands).toEqual([]);
    expect(await f.waiting()).toHaveLength(0);
    await f.run(search, activate, env);
    expect(await stored(f)).toMatchObject([{ outcome: result.outcome }]);
    expect(await f.waiting()).toHaveLength(1);
    expect(commands.length).toBeGreaterThan(0);
  });
}

for (const [label, changes] of [
  ['older revision', { revision: 0 }],
  ['another game', { id: 'other' }],
  ['another player', { black_id: 'charlie' }],
  ['extra participant', { red_id: 'danny' }],
  ['unknown position', { fen: 'unknown:0' }],
  ['unfinished room', { outcome: 'ongoing', reason: null }],
] as const) {
  test(`New opponent retains the unfinished game limit for ${label}`, async () => {
    await using f = await openSearch();
    const { env, commands } = withResult(f, {
      ...(await previousMatch(f)),
      ...changes,
    });
    await expect(f.run(search, prepare, env)).rejects.toMatchObject({
      code: 'limit_reached',
    });
    expect(await stored(f)).toEqual([{ revision: 1, outcome: 'ongoing' }]);
    expect(commands).toEqual([]);
    expect(await f.waiting()).toHaveLength(0);
  });
}
