import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import sql from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  OPPONENT_POOL_KEY,
  OPPONENT_RATING_KEY,
  OPPONENT_TIME_CONTROL_KEY,
} from '@product/game-matchmaking-search-shared/search-config';
import { abortMultiplayerMutation } from '@product/game-matchmaking-shared/abort-multiplayer-mutation';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  DecideMultiplayerGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';
import {
  EVERYONE_LEFT,
  MATCH_AWAY_CLAIM_MS,
  MATCH_PRESENCE_KEY,
  type MatchPresence,
  STAYED_AWAY,
} from '@product/game-matchmaking-shared/match-presence';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import {
  STAND_IN_PLAY_MS,
  TURN_GRACE_MS,
} from '@product/game-matchmaking-shared/match-turn-limit';
import {
  claimWinMutation,
  takeSeatBackMutation,
} from '@product/game-matchmaking-shared/multiplayer-absence-mutations';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { pairScore } from '@product/game-matchmaking-shared/rate-finished-game';
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/resign-multiplayer-mutation';
import { settleMultiplayerClockMutation } from '@product/game-matchmaking-shared/settle-multiplayer-clock-mutation';
import { synchronizeLiveMatchMutation } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import * as z from 'zod';
import { countingRules } from './counting-rules';
import { billing } from './find-local-fixture';
import { MULTISEAT_RULES } from './multiseat-fixture';
import { sealedTx } from './sealed-tx';

const TURN_SECONDS = 30;
const TURN_MS = TURN_SECONDS * 1_000 + TURN_GRACE_MS;
const START_MS = CASE_NOW_MS;
const ME = mutationEnvFor('account without a subscription', START_MS).actorId;

const GAMES = createTurnGames([
  {
    rules: MULTISEAT_RULES,
    capabilities: {
      'vs-bot': {
        bots: { difficulties: ['medium'], choose: () => 'step' },
      },
      matchmaking: {
        namespace: 'four-seat-reference/',
        notice: { side: String, ending: String },
        turnLimit: {
          seconds: TURN_SECONDS,
          winners: (_position, stayed) => stayed,
        },
      },
      history: { record: () => '' },
    },
  },
  {
    rules: countingRules('counting'),
    capabilities: {
      matchmaking: {
        clockChoices: true,
        namespace: 'counting/',
        notice: { side: String, ending: String, timeoutDraw: String },
      },
      history: { record: () => '' },
    },
  },
]);

const held: { db?: Awaited<ReturnType<typeof openConformanceDb>> } = {};
const db = () => present(held.db, 'the database of this test');

beforeEach(async () => {
  held.db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billing,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  await reconcileOutbox(db());
  const { accountId } = mutationEnvFor(
    'account without a subscription',
    START_MS
  );
  const iso = new Date(START_MS).toISOString();
  await db().run(sql`INSERT INTO spaces
    (id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at, ended_at)
    VALUES (${'space-1'}, ${ME}, ${ME}, ${accountId}, ${iso}, ${iso}, ${null}, ${null})`);
});
afterEach(() => held.db?.disconnect());

async function startGame(
  id: string,
  people: {
    readonly whiteId: string;
    readonly blackId: string;
    readonly redId?: string;
    readonly blueId?: string;
  },
  timeControl: string
) {
  let ids = 0;
  await createMultiplayerGame(
    db(),
    {
      id,
      ...people,
      timeControl,
      stakes: 'rated',
      rematchOf: null,
      nowMs: START_MS,
      createId: () => `${id}-${String((ids += 1))}`,
    },
    GAMES
  );
}

const startTable = () =>
  startGame(
    'table',
    { whiteId: ME, blackId: 'bob', redId: 'carol', blueId: 'dave' },
    'four-seat-reference/play'
  );

function at(nowMs: number, rooms?: RoomServicePort) {
  return {
    tx: db(),
    env: {
      ...mutationEnvFor('account without a subscription', nowMs),
      turnGames: GAMES,
      ...(rooms === undefined ? {} : { rooms }),
    },
  };
}

function asked(requestId: string, gameId = 'table') {
  return { spaceId: 'space-1', gameId, requestId };
}

const saved = async (gameId = 'table'): Promise<MultiplayerGame> =>
  present(
    await new MultiplayerGameRepository(db()).byId(gameId),
    'the saved game'
  );

async function free(person: string): Promise<boolean> {
  const rows = await db().query(sql<{ available: boolean | number }>`
    SELECT available FROM matchmaking_owners WHERE id = ${person}`);
  return Boolean(rows[0]?.available);
}

async function roundPlayed(): Promise<void> {
  await db().run(sql`UPDATE chess_multiplayer_games
    SET revision = ${4}, fen = ${'four-seat-reference:4'}, turn_due_revision = ${4}
    WHERE id = ${'table'}`);
}

test('someone who resigns a game for four is free to go, and the others play on', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  expect(await saved()).toMatchObject({
    outcome: 'ongoing',
    stand_ins: 'white',
    turn_due_ms: START_MS + 5_000 + STAND_IN_PLAY_MS,
  });
  expect([await free(ME), await free('bob')]).toEqual([true, false]);
  await expect(
    abortMultiplayerMutation.run(at(START_MS + 6_000), asked('abort'))
  ).rejects.toThrow('A computer player is already playing your side.');
});

test('before play begins, resigning from a seat the computer took is told the seat is gone, not to abort', async () => {
  await startTable();
  await settleMultiplayerClockMutation.run(
    at(START_MS + TURN_MS),
    asked('settle')
  );
  expect(await saved()).toMatchObject({
    outcome: 'ongoing',
    stand_ins: 'white',
  });
  const gone = 'A computer player is already playing your side.';
  await expect(
    resignMultiplayerMutation.run(
      at(START_MS + TURN_MS + 1_000),
      asked('leave')
    )
  ).rejects.toThrow(gone);
  await expect(
    abortMultiplayerMutation.run(at(START_MS + TURN_MS + 1_000), asked('leave'))
  ).rejects.toThrow(gone);
});

test('someone who resigned can take their seat back with a whole turn', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  await takeSeatBackMutation.run(at(START_MS + 5_500), asked('return'));
  expect(await saved()).toMatchObject({
    stand_ins: null,
    turn_due_ms: START_MS + 5_500 + TURN_MS,
  });
  expect(await free(ME)).toBe(false);
  await expect(
    takeSeatBackMutation.run(at(START_MS + 6_000), asked('return again'))
  ).rejects.toThrow('You are already playing your own side.');
});

test('playing on your own turn takes the seat back in the same press', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  await playMultiplayerMoveMutation.run(at(START_MS + 5_500), {
    ...asked('play'),
    revision: 4,
    uci: 'step',
  });
  expect(await saved()).toMatchObject({
    revision: 5,
    turn: 'bob',
    stand_ins: null,
  });
});

// regression: seat-back-saved-but-never-shown
test.each([
  [
    'asking for it',
    (ctx: MutationCtx) => takeSeatBackMutation.run(ctx, asked('return')),
  ],
  [
    'playing a card',
    (ctx: MutationCtx) =>
      playMultiplayerMoveMutation.run(ctx, {
        ...asked('return'),
        revision: 4,
        uci: 'step',
      }),
  ],
])(
  'taking a seat back by %s writes everything before the save commits',
  async (_way, takeBack) => {
    await startTable();
    await roundPlayed();
    await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
    const { env } = at(START_MS + 5_500);
    const { tx, sealed } = sealedTx(db(), env);
    await takeBack({ tx, env });
    expect(sealed()).toBe(true);
    expect(await saved()).toMatchObject({ stand_ins: null });
    expect(await free(ME)).toBe(false);
  }
);

test('a missed turn hands the seat over before the save commits', async () => {
  await startTable();
  await roundPlayed();
  const { env } = at(START_MS + TURN_MS);
  const { tx, sealed } = sealedTx(db(), env);
  await settleMultiplayerClockMutation.run({ tx, env }, asked('settle'));
  expect(sealed()).toBe(true);
  expect(await saved()).toMatchObject({ revision: 5, stand_ins: 'white' });
  expect(await free(ME)).toBe(true);
});

test('someone already in another game cannot take their old seat back', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  await db().run(sql`INSERT INTO chess_multiplayer_games
    (id, white_id, black_id, outcome)
    VALUES (${'pair'}, ${ME}, ${'erin'}, ${'ongoing'})`);
  await expect(
    takeSeatBackMutation.run(at(START_MS + 6_000), asked('return'))
  ).rejects.toThrow('You are already playing another multiplayer game.');
});

test('someone looking for a new opponent cannot take their old seat back', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  await db().run(
    sql`UPDATE matchmaking_owners SET current_id = ${'search'} WHERE id = ${ME}`
  );
  await db().run(sql`INSERT INTO matchmaking_waiting
    (id, owner_id, data, formulas, joined_at)
    VALUES (${'search'}, ${ME}, ${'{}'}, ${'[]'}, ${START_MS + 5_500})`);
  await expect(
    takeSeatBackMutation.run(at(START_MS + 6_000), asked('return'))
  ).rejects.toThrow('You are already looking for an opponent.');
});

test('a missed turn is played by the computer, and the last person left wins', async () => {
  await startTable();
  await roundPlayed();
  const settle = (nowMs: number, request: string) =>
    settleMultiplayerClockMutation.run(at(nowMs), asked(request));

  await settle(START_MS + TURN_MS - 1, 'early');
  expect(await saved()).toMatchObject({ revision: 4, stand_ins: null });

  await settle(START_MS + TURN_MS, 'first');
  expect(await saved()).toMatchObject({
    revision: 5,
    turn: 'bob',
    stand_ins: 'white',
  });
  await settle(START_MS + 2 * TURN_MS, 'second');
  expect(await saved()).toMatchObject({
    revision: 6,
    turn: 'carol',
    stand_ins: 'white,black',
  });
  await settle(START_MS + 3 * TURN_MS, 'third');
  expect(await saved()).toMatchObject({
    outcome: 'blue',
    reason: EVERYONE_LEFT,
  });
  expect(await free('dave')).toBe(true);
});

test('a game nobody got going ends without a result when everyone but one leaves', async () => {
  await startTable();
  for (const turn of [1, 2, 3])
    await settleMultiplayerClockMutation.run(
      at(START_MS + turn * TURN_MS),
      asked(`turn ${String(turn)}`)
    );
  expect(await saved()).toMatchObject({
    outcome: 'aborted',
    reason: EVERYONE_LEFT,
  });
});

function roomsWith(presence: MatchPresence): RoomServicePort {
  return {
    read: async (topic) =>
      topic === matchRoomTopic('pair')
        ? { [MATCH_PRESENCE_KEY]: presence }
        : {},
    hasAuthority: async () => false,
    send: async (_topic, _id, payload) =>
      DecideMultiplayerGame.is(payload)
        ? {
            ok: false,
            error: {
              type: ROOM_ERROR_TYPE.conflict,
              code: MATCH_NOT_IN_ROOM,
              reason: 'this game is unavailable',
            },
          }
        : { ok: true, state: {} },
    setAvailability: async () => undefined,
    disconnect: async () => undefined,
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => undefined,
  };
}

test('an opponent who stays away for a minute loses to the person who waited', async () => {
  await startGame('pair', { whiteId: ME, blackId: 'bob' }, 'counting/5+0');
  await db().run(sql`UPDATE chess_multiplayer_games
    SET revision = ${2}, fen = ${'counting:1'}, turn = ${'bob'} WHERE id = ${'pair'}`);
  const rooms = roomsWith({
    [ME]: { here: true, since: START_MS },
    bob: { here: false, since: START_MS },
  });
  const claim = (nowMs: number, request: string, live?: RoomServicePort) =>
    claimWinMutation.run(at(nowMs, live), asked(request, 'pair'));
  const refusal = 'Your opponent may still return.';

  await expect(
    claim(START_MS + MATCH_AWAY_CLAIM_MS - 1, 'early', rooms)
  ).rejects.toThrow(refusal);
  await expect(claim(START_MS + MATCH_AWAY_CLAIM_MS, 'unseen')).rejects.toThrow(
    refusal
  );
  await claim(START_MS + MATCH_AWAY_CLAIM_MS, 'claim', rooms);
  expect(await saved('pair')).toMatchObject({
    outcome: 'white',
    reason: STAYED_AWAY,
  });
});

test('people who left lose to everyone who stayed and settle nothing between themselves', () => {
  const game = { outcome: 'white', stand_ins: 'white,red' } as const;
  expect(pairScore(game, 'white', 'black')).toBe(0);
  expect(pairScore(game, 'black', 'white')).toBe(1);
  expect(pairScore(game, 'white', 'red')).toBeNull();
  expect(pairScore({ ...game, stand_ins: null }, 'white', 'black')).toBe(1);
  const shared = {
    outcome: 'draw',
    winners: 'black,blue',
    stand_ins: 'white',
  } as const;
  expect(pairScore(shared, 'black', 'blue')).toBe(0.5);
  expect(pairScore(shared, 'black', 'red')).toBe(1);
  expect(pairScore(shared, 'red', 'blue')).toBe(0);
  expect(pairScore(shared, 'white', 'red')).toBe(0);
});

async function seedWaitingSearch(
  timeControl: string,
  rating: number
): Promise<void> {
  const data = JSON.stringify({
    [OPPONENT_POOL_KEY]: timeControl,
    [OPPONENT_RATING_KEY]: rating,
    [OPPONENT_TIME_CONTROL_KEY]: timeControl,
  });
  await db().run(
    sql`UPDATE matchmaking_owners SET current_id = ${'search-1'}, available = ${true} WHERE id = ${ME}`
  );
  await db().run(sql`INSERT INTO matchmaking_waiting
    (id, owner_id, data, formulas, joined_at, primary_rating, primary_bucket)
    VALUES (${'search-1'}, ${ME}, ${data}, ${'[]'}, ${START_MS + 5_500}, ${rating}, ${Math.floor(rating / 50)})`);
}

async function finishTableForRemainingPlayers(): Promise<void> {
  const repo = new MultiplayerGameRepository(db());
  const before = await saved();
  await repo.save(
    before,
    {
      ...before,
      revision: before.revision + 1,
      turn: '',
      outcome: 'black',
      reason: 'finished',
    },
    START_MS + 10_000,
    { server: true }
  );
}

test('finishing a rated game updates an active waiting search of a prior stand-in in the same rating pool', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  await seedWaitingSearch('four-seat-reference/play', 1500);
  await finishTableForRemainingPlayers();

  const [ratingRow] = await db().query(sql<{ rating: number }>`
    SELECT rating FROM chess_multiplayer_ratings WHERE owner_id = ${ME}`);
  const [waitingRow] = await db().query(
    sql<{
      data: string;
      primary_rating: number;
      primary_bucket: number;
    }>`SELECT data, primary_rating, primary_bucket FROM matchmaking_waiting WHERE id = ${'search-1'}`
  );
  expect(ratingRow?.rating).toBeLessThan(1500);
  expect(waitingRow?.primary_rating).toBe(ratingRow?.rating);
  expect(waitingRow?.primary_bucket).toBe(
    Math.floor((ratingRow?.rating ?? 0) / 50)
  );
  expect(
    z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(waitingRow?.data ?? '{}'))[OPPONENT_RATING_KEY]
  ).toBe(ratingRow?.rating);
});

test('finishing a rated game leaves a prior stand-in waiting search in another rating pool unchanged', async () => {
  await startTable();
  await roundPlayed();
  await resignMultiplayerMutation.run(at(START_MS + 5_000), asked('resign'));
  await seedWaitingSearch('counting/5+0', 1500);
  await finishTableForRemainingPlayers();

  const [waitingRow] = await db().query(
    sql<{
      data: string;
      primary_rating: number;
    }>`SELECT data, primary_rating FROM matchmaking_waiting WHERE id = ${'search-1'}`
  );
  expect(waitingRow?.primary_rating).toBe(1500);
  expect(
    z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(waitingRow?.data ?? '{}'))[OPPONENT_RATING_KEY]
  ).toBe(1500);
});

test('a hostile joined watcher cannot reach the match through move, claim, settle, resign or sync', async () => {
  await startTable();
  await roundPlayed();
  await db().run(
    sql`INSERT INTO spaces_users(id, space_id, user_id, joined) VALUES ('guest', 'space-1', 'watcher', ${true})`
  );
  const before = await saved();
  const calls: string[] = [];
  const ctx = at(START_MS + MATCH_AWAY_CLAIM_MS, {
    ...roomsWith({}),
    read: async (topic) => {
      if (topic === matchRoomTopic('table')) calls.push(topic);
      return {};
    },
    send: async (topic) => {
      calls.push(topic);
      return { ok: true, state: {} };
    },
  });
  const watcher = {
    ...ctx,
    env: { ...ctx.env, actorId: 'watcher', accountId: 'watcher' },
  };
  const move = { ...asked('move'), revision: 4, uci: 'step' };
  await playMultiplayerMoveMutation.prepare?.(watcher, move);
  await expect(playMultiplayerMoveMutation.run(watcher, move)).rejects.toThrow(
    'Only the matched'
  );
  for (const command of [
    claimWinMutation,
    settleMultiplayerClockMutation,
    resignMultiplayerMutation,
  ]) {
    const args = asked(command.name);
    await command.prepare?.(watcher, args);
    await expect(command.run(watcher, args)).rejects.toThrow(
      'Only the matched'
    );
  }
  await expect(
    synchronizeLiveMatchMutation.run(watcher, asked('sync'))
  ).rejects.toThrow('No multiplayer game');
  expect(calls).toEqual([]);
  expect(await saved()).toEqual(before);
});
