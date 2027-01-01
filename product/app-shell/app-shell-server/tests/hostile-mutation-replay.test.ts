import { afterAll, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  forgetEarlierSearches,
  REQUESTS_KEPT_MS,
} from '@platform/matchmaking-sql-shared/earlier-searches';
import sql from '@platform/sql-shared/sql';
import { MAX_KNOWN_BUCKETS_PER_MONTH } from '@platform/sync-engine-server/known-mutation-buckets';
import {
  CHANGES_KNOWN_PER_MONTH,
  forgetSettledReceipts,
  RECEIPT_KEPT_MS,
} from '@platform/sync-engine-server/known-mutations';
import { sha256Hex } from '@platform/sync-engine-shared/canonical';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { SEARCH_LEASE_MS } from '@product/game-matchmaking-shared/search-projection';
import { USED_ALLOWANCE_KEPT_MS } from '@product/permissions-shared/ledger-time';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import {
  ALICE,
  BOB,
  CLIENT_ID,
  DAY_MS,
  openReplayHarness,
  PUZZLE_FEN,
  PUZZLE_ID,
  PUZZLE_MOVES,
} from './hostile-mutation-replay-fixture';

const h = await openReplayHarness();

afterAll(async () => {
  await h.state.db.disconnect();
});

beforeEach(async () => {
  await h.reset();
});

test('consumeQuota forged createdAt replay cannot double-charge after 100d ledger pruning', async () => {
  const payload = {
    id: 'q-1',
    quota: ACTION.puzzleRatedSolve,
    idempotencyKey: 'q-key-1',
    amount: 1,
  };
  expect(
    (await h.send({ id: 'm-quota-1', name: 'consumeQuota', payload })).status
  ).toBe('applied');
  expect(await h.countRows('permissions_quota_ledger')).toBe(1);

  await h.pruneReceipts(USED_ALLOWANCE_KEPT_MS + DAY_MS);
  await h.state.db.run(sql`DELETE FROM permissions_quota_ledger`);
  expect(await h.countRows('permissions_quota_ledger')).toBe(0);

  await h.replayForged({ id: 'm-quota-1', name: 'consumeQuota', payload });
  expect(await h.countRows('permissions_quota_ledger')).toBe(0);
});

test('appendPuzzleInteraction used-hint forged createdAt replay cannot double-charge after 100d ledger pruning', async () => {
  const payload = {
    interactionId: 'hint-1',
    ownerId: ALICE,
    puzzleId: PUZZLE_ID,
    puzzleRating: 1200,
    kind: 'used-hint',
    solveIdx: 0,
  };
  expect(
    (
      await h.send({
        id: 'm-hint-1',
        name: 'appendPuzzleInteraction',
        payload,
      })
    ).status
  ).toBe('applied');
  expect(await h.countRows('permissions_quota_ledger')).toBe(1);

  await h.pruneReceipts(USED_ALLOWANCE_KEPT_MS + DAY_MS);
  await h.state.db.run(sql`DELETE FROM permissions_quota_ledger`);
  await h.state.db.run(sql`DELETE FROM chess_puzzle_interactions`);

  await h.replayForged({
    id: 'm-hint-1',
    name: 'appendPuzzleInteraction',
    payload,
  });
  expect(await h.countRows('permissions_quota_ledger')).toBe(0);
});

test('ratePuzzleAttempt forged createdAt replay cannot double-rate even if rating event row is absent', async () => {
  const now = new Date(h.state.nowMs).toISOString();
  await h.state.db.run(sql`
    INSERT INTO chess_puzzles (id, fen, moves, rating, rating_deviation, popularity, nb_plays, themes, game_url, opening_tags, position_key, created_at, updated_at, deleted_at)
    VALUES (${PUZZLE_ID}, ${PUZZLE_FEN}, ${PUZZLE_MOVES}, ${1200}, ${100}, ${100}, ${10}, ${'[]'}, ${''}, ${'[]'}, ${PUZZLE_ID}, ${now}, ${now}, ${null})
  `);
  await h.state.db.run(sql`
    INSERT INTO permissions_quota_ledger (id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version, created_at, updated_at, deleted_at)
    VALUES (${'rated:chess/p1:1'}, ${ALICE}, ${ACTION.puzzleRatedSolve}, ${'rated:chess/p1:1'}, ${1}, ${now}, ${'v1'}, ${now}, ${now}, ${null})
  `);
  await h.state.db.run(sql`
    INSERT INTO chess_puzzle_interactions (id, owner_id, puzzle_id, puzzle_rating, kind, solve_idx, uci, correct, "at", activity_order, created_at, updated_at, deleted_at)
    VALUES (${'int-start'}, ${ALICE}, ${PUZZLE_ID}, ${1200}, ${'started'}, ${0}, ${null}, ${null}, ${now}, ${1}, ${now}, ${now}, ${null}),
           (${'int-move'}, ${ALICE}, ${PUZZLE_ID}, ${1200}, ${'moved'}, ${0}, ${'e1e8'}, ${1}, ${now}, ${2}, ${now}, ${now}, ${null})
  `);
  const payload = {
    attemptKey: 'att-1',
    solveIdx: 0,
    ownerId: ALICE,
    puzzleId: PUZZLE_ID,
    puzzleRating: 1200,
    puzzleRatingDeviation: 100,
    outcome: 'solved',
    scorePermille: 1000,
    followedLine: 'e1e8',
  };
  expect(
    (await h.send({ id: 'm-rate-1', name: 'ratePuzzleAttempt', payload }))
      .status
  ).toBe('applied');
  expect(await h.countRows('chess_puzzle_rating_events')).toBe(1);

  await h.pruneReceipts();
  await h.state.db.run(sql`DELETE FROM chess_puzzle_rating_events`);

  await h.replayForged({
    id: 'm-rate-1',
    name: 'ratePuzzleAttempt',
    payload,
  });
  expect(await h.countRows('chess_puzzle_rating_events')).toBe(0);
});

test('the server binds prepared searches to the authenticated device and its own clock across retries', async () => {
  const terms = {
    timeControl: '5+0',
    spaceControl: { clientId: CLIENT_ID, token: 'tok-1' },
  };
  const issuedAt = h.state.nowMs;
  const phase = (id: string, requestId: string, step: 'prepare' | 'activate') =>
    h.send({
      id,
      name: 'preparedOpponentSearch@v1',
      payload: { ...terms, requestId: `${issuedAt}:${requestId}`, phase: step },
      createdAtMs: h.state.nowMs - 60_000,
    });
  expect((await phase('prepare-1', 'first', 'prepare')).status).toBe('applied');
  h.state.secondDevice = true;
  try {
    expect((await phase('activate-foreign', 'first', 'activate')).code).toBe(
      'CHESS_UNAVAILABLE'
    );
  } finally {
    h.state.secondDevice = false;
  }
  h.state.nowMs += 15_000;
  expect((await phase('activate-expired', 'first', 'activate')).code).toBe(
    'CHESS_UNAVAILABLE'
  );
  expect((await phase('prepare-2', 'second', 'prepare')).status).toBe(
    'applied'
  );
  expect(await h.countRows('matchmaking_waiting')).toBe(0);
  expect(await h.countRows('outbox_events')).toBe(0);
  for (const id of ['activate-2', 'activate-2', 'retry-2'])
    expect((await phase(id, 'second', 'activate')).status).toBe('applied');
  expect(await h.countRows('matchmaking_waiting')).toBe(1);
  expect(await h.countRows('outbox_events')).toBe(1);
});

async function startPhoneSearch(id: string) {
  const result = await h.send({
    id,
    name: 'findChessOpponent',
    payload: {
      requestId: id,
      timeControl: '5+0',
      spaceControl: { clientId: CLIENT_ID, token: 'phone' },
    },
  });
  expect(result.status).toBe('applied');
  const [row] = await h.state.db.query(sql<{ search_id: string }>`
    SELECT search_id FROM chess_opponent_searches
    WHERE owner_id = ${ALICE} AND standing = 'waiting'`);
  return present(row, 'a waiting search on the phone').search_id;
}

test('the server only transfers control for a live standalone Stop and ignores its replay after replacement', async () => {
  const searchId = await startPhoneSearch('original');
  const send = async (
    id: string,
    extra: Readonly<Record<string, unknown>> = {},
    createdAtMs = h.state.nowMs
  ) => {
    h.state.secondDevice = true;
    try {
      return await h.send({
        id,
        clientId: 'laptop',
        name: 'takeControlAndStopOpponentSearch@v1',
        createdAtMs,
        payload: {
          requestId: 'stop',
          searchId,
          spaceControl: { clientId: 'laptop', token: 'second' },
          ...extra,
        },
      });
    } finally {
      h.state.secondDevice = false;
    }
  };
  expect((await send('pending', { pendingFind: 'original' })).code).toBe(
    'INVALID_ARGS'
  );
  expect((await send('space', { spaceId: 'friends' })).code).toBe(
    'INVALID_ARGS'
  );
  expect((await send('take')).status).toBe('applied');
  const replacement = await startPhoneSearch('replacement');
  expect((await send('retry')).status).toBe('applied');
  expect((await send('late', { requestId: 'late' })).code).toBe(
    'CHESS_NO_SEARCH'
  );
  const requested = h.state.nowMs;
  h.state.nowMs += SEARCH_LEASE_MS;
  const expired = { requestId: 'expired', searchId: replacement };
  expect((await send('expired', expired, requested)).code).toBe(
    'CHESS_NO_SEARCH'
  );
  const [control] = await h.state.db.query(sql<{
    client_id: string;
    epoch: number;
  }>`
    SELECT client_id, epoch FROM chess_multiplayer_device_control WHERE owner_id = ${ALICE}`);
  expect(control).toEqual({ client_id: CLIENT_ID, epoch: 3 });
});

test('findChessOpponent forged createdAt replay cannot reopen a search after matchmaking_requests pruning', async () => {
  const payload = {
    requestId: 'search-1',
    timeControl: '5+0',
    stakes: 'rated',
    spaceControl: { clientId: CLIENT_ID, token: 'tok-1' },
  };
  expect(
    (await h.send({ id: 'm-find-1', name: 'findChessOpponent', payload }))
      .status
  ).toBe('applied');
  expect(await h.countRows('matchmaking_waiting')).toBe(1);
  expect(await h.countRows('outbox_events')).toBe(1);

  h.state.nowMs += RECEIPT_KEPT_MS + REQUESTS_KEPT_MS;
  const closedAt = new Date(
    h.state.nowMs - REQUESTS_KEPT_MS - 1_000
  ).toISOString();
  await h.state.db.run(
    sql`UPDATE matchmaking_waiting SET deleted_at = ${closedAt}`
  );
  await h.state.db.run(
    sql`UPDATE chess_opponent_searches SET standing = ${'cancelled'}, deleted_at = ${closedAt}`
  );
  await h.state.db.run(sql`UPDATE matchmaking_owners SET current_id = ${null}`);
  await h.state.db.run(
    sql`UPDATE matchmaking_requests SET created_at = ${closedAt}`
  );
  await forgetEarlierSearches(h.state.db, {
    ownerId: ALICE,
    nowMs: h.state.nowMs,
  });
  await h.pruneReceipts(0);

  expect(await h.countRows('matchmaking_waiting')).toBe(0);
  expect(await h.countRows('outbox_events')).toBe(1);

  await h.replayForged({
    id: 'm-find-1',
    name: 'findChessOpponent',
    payload,
  });
  expect(await h.countRows('matchmaking_waiting')).toBe(0);
  expect(await h.countRows('outbox_events')).toBe(1);
});

test('takeMultiplayerDeviceControl forged createdAt replay cannot hijack control or bump epoch', async () => {
  const first = { clientId: 'c-1', token: 'tok-1' };
  expect(
    (
      await h.send({
        id: 'm-ctrl-1',
        name: 'takeMultiplayerDeviceControl',
        payload: first,
      })
    ).status
  ).toBe('applied');
  const second = { clientId: 'c-2', token: 'tok-2', expectedToken: 'tok-1' };
  expect(
    (
      await h.send({
        id: 'm-ctrl-2',
        name: 'takeMultiplayerDeviceControl',
        payload: second,
        seq: 2,
      })
    ).status
  ).toBe('applied');

  await h.pruneReceipts();
  await h.replayForged({
    id: 'm-ctrl-1',
    name: 'takeMultiplayerDeviceControl',
    payload: first,
  });

  const [row] = await h.state.db.query(
    sql<{ client_id: string; epoch: number }>`
      SELECT client_id, epoch FROM chess_multiplayer_device_control WHERE owner_id = ${ALICE}
    `
  );
  expect(row).toEqual({ client_id: 'c-2', epoch: 2 });
});

async function seedAndFinishMatchForRematch() {
  await createRematchGame();
  const control = { clientId: CLIENT_ID, token: 'resign-tok' };
  expect(
    (
      await h.send({
        id: 'm-resign-ctrl',
        name: 'takeMultiplayerDeviceControl',
        payload: control,
      })
    ).status
  ).toBe('applied');
  await h.state.db.run(
    sql`UPDATE chess_multiplayer_games SET revision = 2, fen = ${'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'} WHERE id = ${'g-1'}`
  );
  const resign = {
    gameId: 'g-1',
    requestId: 'req-resign-1',
    spaceControl: control,
  };
  const offer = {
    gameId: 'g-1',
    requestId: 'req-offer-1',
    spaceControl: control,
  };
  const decline = { gameId: 'g-1', requestId: 'req-decline-1' };
  expect(
    (
      await h.send({
        id: 'm-resign-1',
        name: 'resignMultiplayer',
        payload: resign,
        seq: 2,
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-rematch-offer-1',
        name: 'offerMultiplayerRematch',
        payload: offer,
        seq: 3,
      })
    ).status
  ).toBe('applied');
  expect(
    (
      await h.send({
        id: 'm-rematch-decline-1',
        name: 'declineMultiplayerRematch',
        payload: decline,
        actorId: BOB,
        clientId: 'phone-bob',
      })
    ).status
  ).toBe('applied');
  return { resign, offer, decline };
}

test('offerMultiplayerRematch, declineMultiplayerRematch, and resignMultiplayer forged replays leave match state untouched', async () => {
  const { resign, offer, decline } = await seedAndFinishMatchForRematch();
  const [before] = await h.state.db.query(
    sql<{ outcome: string; rematch_offer_by: string; revision: number }>`
      SELECT outcome, rematch_offer_by, revision FROM chess_multiplayer_games WHERE id = ${'g-1'}
    `
  );
  await h.pruneReceipts();
  await h.state.db.run(sql`DELETE FROM chess_multiplayer_commands`);

  await h.replayForged({
    id: 'm-resign-1',
    name: 'resignMultiplayer',
    payload: resign,
  });
  await h.replayForged({
    id: 'm-rematch-offer-1',
    name: 'offerMultiplayerRematch',
    payload: offer,
  });
  await h.replayForged({
    id: 'm-rematch-decline-1',
    name: 'declineMultiplayerRematch',
    payload: decline,
    actorId: BOB,
    clientId: 'phone-bob',
  });

  const [after] = await h.state.db.query(
    sql<{ outcome: string; rematch_offer_by: string; revision: number }>`
      SELECT outcome, rematch_offer_by, revision FROM chess_multiplayer_games WHERE id = ${'g-1'}
    `
  );
  expect(after).toEqual(before);
});

test('consumeQuota forged clientId replay cannot double-charge or write under another device id after 7d pruning', async () => {
  const payload = {
    id: 'q-forged-1',
    quota: ACTION.puzzleRatedSolve,
    idempotencyKey: 'q-forged-key-1',
    amount: 1,
  };
  expect(
    (
      await h.send({
        id: 'm-quota-forged-1',
        name: 'consumeQuota',
        payload,
        clientId: `dev-${ALICE}`,
      })
    ).status
  ).toBe('applied');
  expect(await h.countRows('permissions_quota_ledger')).toBe(1);

  await h.pruneReceipts(USED_ALLOWANCE_KEPT_MS + DAY_MS);
  await h.state.db.run(sql`DELETE FROM permissions_quota_ledger`);
  expect(
    await h.state.db.query(
      sql<{
        id: string;
      }>`SELECT id FROM sync_engine_known_mutations ORDER BY id`
    )
  ).toEqual([{ id: `2026-12:acct:${ALICE}` }, { id: `2026-12:dev-${ALICE}` }]);

  await h.replayForged({
    id: 'm-quota-forged-1',
    name: 'consumeQuota',
    payload,
    clientId: 'forged-other-device',
  });
  expect(await h.countRows('permissions_quota_ledger')).toBe(0);
});

test('consumeQuota pins its receipt on Postgres when all monthly buckets are saturated', async () => {
  const now = new Date(h.state.nowMs).toISOString();
  const full = sha256Hex('filler').slice(0, 12).repeat(CHANGES_KNOWN_PER_MONTH);
  for (let bucket = 0; bucket < MAX_KNOWN_BUCKETS_PER_MONTH; bucket += 1) {
    const id =
      bucket === 0 ? `2026-12:dev-${ALICE}` : `2026-12:dev-${ALICE}#${bucket}`;
    await h.state.db.run(sql`
      INSERT INTO sync_engine_known_mutations (id, keys, created_at, updated_at, deleted_at)
      VALUES (${id}, ${full}, ${now}, ${now}, ${null})
    `);
  }
  const payload = {
    id: 'q-pinned-1',
    quota: ACTION.puzzleRatedSolve,
    idempotencyKey: 'q-pinned-key-1',
    amount: 1,
  };
  expect(
    (
      await h.send({
        id: 'm-quota-pinned-1',
        name: 'consumeQuota',
        payload,
        clientId: `dev-${ALICE}`,
      })
    ).status
  ).toBe('applied');
  expect(await h.countRows('permissions_quota_ledger')).toBe(1);

  h.state.nowMs += USED_ALLOWANCE_KEPT_MS + DAY_MS;
  await h.state.db.run(sql`DELETE FROM permissions_quota_ledger`);
  expect(
    await forgetSettledReceipts(h.state.db, {
      nowMs: h.state.nowMs,
      limit: 25,
    })
  ).toBe(0);
  const [pinned] = await h.state.db.query(
    sql<{ id: string; client_id: string }>`
      SELECT id, client_id FROM sync_engine_mutations_applied WHERE id = ${'m-quota-pinned-1'}
    `
  );
  expect(pinned).toEqual({
    id: 'm-quota-pinned-1',
    client_id: `dev-${ALICE}`,
  });

  await h.replayForged({
    id: 'm-quota-pinned-1',
    name: 'consumeQuota',
    payload,
    clientId: 'forged-other-device',
  });
  expect(await h.countRows('permissions_quota_ledger')).toBe(0);
});

async function createRematchGame() {
  await createMultiplayerGame(
    h.state.db,
    {
      id: 'g-1',
      whiteId: ALICE,
      blackId: BOB,
      timeControl: '5+0',
      stakes: 'casual',
      rematchOf: null,
      nowMs: h.state.nowMs,
      serverNow: () => new Date(h.state.nowMs),
      createId: () => `gen-${++h.state.ids}`,
    },
    h.state.turnGames
  );
}

async function preparedSearch(nonce: string) {
  const pendingFind = `${h.state.nowMs}:${nonce}`;
  const spaceControl = { clientId: CLIENT_ID, token: 'cancel-me' };
  const searchId = JSON.stringify([ALICE, pendingFind]);
  const phase = (id: string, step: 'prepare' | 'activate') =>
    h.send({
      id,
      name: 'preparedOpponentSearch@v1',
      payload: { requestId: pendingFind, spaceControl, timeControl: '5+0', phase: step },
    });
  const withdraw = (id: string, changes: Readonly<Record<string, unknown>> = {}) =>
    h.send({
      id,
      name: 'withdrawPreparedOpponentSearch@v1',
      payload: { requestId: `withdraw-${nonce}`, spaceControl, pendingFind, searchId, ...changes },
    });
  expect((await phase(`prepare-${nonce}`, 'prepare')).status).toBe('applied');
  return { withdraw, activate: (id: string) => phase(id, 'activate'), searchId };
}

async function openSearches() {
  return h.state.db.query(sql<{ id: string }>`
    SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`);
}

test('the independent withdrawal route enforces the authenticated device, ticket and proof before disarming activation', async () => {
  const first = await preparedSearch('first');
  h.state.secondDevice = true;
  try {
    expect((await first.withdraw('other-device')).code).toBe('CHESS_UNAVAILABLE');
  } finally {
    h.state.secondDevice = false;
  }
  expect((await first.withdraw('without-ticket', { pendingFind: undefined })).code).toBe('INVALID_ARGS');
  expect((await first.withdraw('wrong-ticket', { searchId: 'other' })).code).toBe('CHESS_NO_SEARCH');
  expect((await first.withdraw('wrong-proof', {
    spaceControl: { clientId: CLIENT_ID, token: 'wrong' },
  })).code).toBe('CHESS_UNAVAILABLE');
  expect((await first.withdraw('withdraw')).status).toBe('applied');
  expect((await first.activate('late-activation')).code).toBe('CHESS_UNAVAILABLE');
  expect(await openSearches()).toEqual([]);
  expect(await h.countRows('outbox_events')).toBe(0);
});

test('a lost activation or withdrawal acknowledgement cannot reopen the wait or cancel its successor', async () => {
  const first = await preparedSearch('first');
  expect((await first.activate('activate')).status).toBe('applied');
  expect(await openSearches()).toEqual([{ id: first.searchId }]);
  expect((await first.withdraw('withdraw')).status).toBe('applied');
  expect(await openSearches()).toEqual([]);
  const next = await preparedSearch('next');
  expect((await next.activate('next-activation')).status).toBe('applied');
  for (const id of ['withdraw', 'retry-withdraw'])
    expect((await first.withdraw(id)).status).toBe('applied');
  for (const id of ['activate', 'retry-activate'])
    expect((await first.activate(id)).status).toBe('applied');
  expect((await next.withdraw('reuse', { requestId: 'withdraw-first' })).code).toBe('CHESS_REQUEST_REUSED');
  expect(await openSearches()).toEqual([{ id: next.searchId }]);
});

test('concurrent activation and independent withdrawal converge on a terminal search', async () => {
  const search = await preparedSearch('race');
  const [activated, withdrawn] = await Promise.all([
    search.activate('activate'),
    search.withdraw('withdraw'),
  ]);
  expect(withdrawn.status).toBe('applied');
  if (activated.status !== 'applied') expect(activated.code).toBe('CHESS_UNAVAILABLE');
  expect(await openSearches()).toEqual([]);
  expect((await search.withdraw('withdraw-again')).status).toBe('applied');
  await search.activate('activate-again');
  expect(await openSearches()).toEqual([]);
});
