import { expect, test } from 'bun:test';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import { ROOM_WIRE_KIND } from '@platform/room-shared/wire';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  MatchMoveApplied,
  MultiplayerGameChanged,
  matchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { matchWinners } from '@product/game-matchmaking-shared/match-winners';
import { reconcileLiveGames } from '@product/game-matchmaking-shared/reconcile-live-games';
import { synchronizeLiveMatchMutation } from '@product/game-matchmaking-shared/synchronize-live-match-mutation';
import { MatchMoveCompact } from '@product/game-session-shared/simulation-match-input';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  createAuthoritativeFixture,
  MINI_C4,
  MINI_CHESS,
  MINI_SHARED,
  PGN_HEADER,
  sendRawWireCommand,
} from './authoritative-turn-match-fixture';

type Fixture = Awaited<ReturnType<typeof createAuthoritativeFixture>>;

async function playChessFoolsMate(f: Fixture) {
  const alice = await f.connect('alice');
  const bob = await f.connect('bob');
  const firstMove = {
    identity: 'alice',
    grants: [PERMISSION.gameMultiplayerPlay],
    id: 'alice-move-1-dedup',
    ts: f.time.clock.now(),
    payload: SubmitMatchMove({
      gameId: 'chess-live-1',
      revision: 0,
      uci: 'f2f3',
    }),
  };
  const first = await sendRawWireCommand(f.server(), firstMove);
  const duplicate = await sendRawWireCommand(f.server(), firstMove);
  expect(first.some((m) => m.kind === ROOM_WIRE_KIND.committed)).toBe(true);
  expect(duplicate.some((m) => m.kind === ROOM_WIRE_KIND.committed)).toBe(true);
  expect(matchRoomGame(f.server().getCommittedState())?.revision).toBe(1);

  const remaining = [
    { player: bob, revision: 1, uci: 'e7e5' },
    { player: alice, revision: 2, uci: 'g2g4' },
    { player: bob, revision: 3, uci: 'd8h4' },
  ];
  for (const step of remaining) {
    await alice.transport.flush();
    await bob.transport.flush();
    f.time.clock.advance(2_000);
    const res = await step.player.client
      .command(
        SubmitMatchMove({
          gameId: 'chess-live-1',
          revision: step.revision,
          uci: step.uci,
        })
      )
      .wait();
    expect(res.kind).toBe('committed');
    if (step.revision === 1) {
      await f.server().injectServiceCommand({
        id: 'delayed-outbox-rev-0',
        identity: ROOM_SERVICE_IDENTITY,
        payload: MultiplayerGameChanged(f.seeded),
      });
      expect(matchRoomGame(f.server().getCommittedState())?.revision).toBe(2);
    }
  }
}

async function expectFinishedOnce(f: Fixture) {
  const ratings = await f.db.query(sql<{ games: number }>`
    SELECT games FROM chess_multiplayer_ratings ORDER BY owner_id`);
  expect(ratings.map((row) => row.games)).toEqual([1, 1]);
  const times = await f.db.query(sql<{ turn_times: string | null }>`
    SELECT turn_times FROM chess_multiplayer_games WHERE id = ${'chess-live-1'}`);
  expect(times).toEqual([{ turn_times: null }]);
  const archived = await f.db.query(sql<{ payload: string }>`
    SELECT payload FROM match_history WHERE id = ${'chess-live-1'}`);
  expect(archived).toHaveLength(1);
  expect(JSON.parse(archived[0]?.payload ?? '{}')).toMatchObject({
    c: [null, null, 298_000, 298_000],
  });
}

test('rejects spectator, non-participant, wrong-turn, and illegal moves on the DO', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, 'chess-guards-1');
  try {
    const cases = [
      {
        identity: 'eve',
        grants: [PERMISSION.gameMultiplayerWatch],
        id: 'spec-1',
        uci: 'f2f3',
      },
      {
        identity: 'mallory',
        grants: [PERMISSION.gameMultiplayerPlay],
        id: 'outsider-1',
        uci: 'f2f3',
      },
      {
        identity: 'bob',
        grants: [PERMISSION.gameMultiplayerPlay],
        id: 'wrong-turn-1',
        uci: 'f2f3',
      },
      {
        identity: 'alice',
        grants: [PERMISSION.gameMultiplayerPlay],
        id: 'illegal-1',
        uci: 'a2a4',
      },
    ];
    for (const attempt of cases) {
      const frames = await sendRawWireCommand(f.server(), {
        ...attempt,
        ts: f.time.clock.now(),
        payload: SubmitMatchMove({
          gameId: 'chess-guards-1',
          revision: 0,
          uci: attempt.uci,
        }),
      });
      expect(frames.some((m) => m.kind === ROOM_WIRE_KIND.rejected)).toBe(true);
    }
    expect(matchRoomGame(f.server().getCommittedState())?.revision).toBe(0);
    const sqlRow = await new MultiplayerGameRepository(f.db).byId(
      'chess-guards-1'
    );
    expect(sqlRow?.revision).toBe(0);
  } finally {
    await f.dispose();
  }
});

test('authoritative chess match runs with 0 SQL writes, O(1) deltas, dedup, cold restore, and once-only finalization', async () => {
  const f = await createAuthoritativeFixture(MINI_CHESS, 'chess-live-1');
  try {
    await playChessFoolsMate(f);
    const beforeFinalize = await new MultiplayerGameRepository(f.db).byId(
      'chess-live-1'
    );
    expect(beforeFinalize).toMatchObject({ revision: 0, outcome: 'ongoing' });

    const logEvents = (await f.storage.loadEventsAfter(f.topic, 0)).map(
      (entry) => entry.event
    );
    const compactMoves = logEvents.filter(MatchMoveCompact.is);
    const fullMoves = logEvents.filter(MatchMoveApplied.is);
    expect(compactMoves.map((e) => e.payload[1])).toEqual([
      'f2f3',
      'e7e5',
      'g2g4',
    ]);
    expect(fullMoves.map((e) => e.payload.pgnDelta)).toEqual(['Qh4# *']);

    const expectedPgn = `${PGN_HEADER}1. f3 e5 2. g4 Qh4# *`;
    const restarted = await f.coldRestart();
    expect(matchRoomGame(restarted.getCommittedState())).toMatchObject({
      revision: 4,
      fen: 'mc:4',
      pgn: expectedPgn,
      outcome: 'black',
      reason: 'checkmate',
      turn: '',
    });

    const finalize = (requestId: string) =>
      f.db.transaction((tx) =>
        synchronizeLiveMatchMutation.run(
          { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
          { gameId: 'chess-live-1', requestId }
        )
      );
    await finalize('finalize-1');
    await finalize('finalize-2');
    const saved = await new MultiplayerGameRepository(f.db).byId(
      'chess-live-1'
    );
    expect(saved).toMatchObject({
      revision: 4,
      fen: 'mc:4',
      pgn: expectedPgn,
      outcome: 'black',
      reason: 'checkmate',
      turn: '',
    });
    expect(saved?.white_rating_diff).not.toBeNull();
    await expectFinishedOnce(f);
  } finally {
    await f.dispose();
  }
});

test('two of three players finishing level both win, for everyone watching and in the saved game', async () => {
  const f = await createAuthoritativeFixture(MINI_SHARED, 'shared-live-1');
  try {
    const people = [
      await f.connect('alice'),
      await f.connect('bob'),
      await f.connect('carol'),
    ];
    for (const [revision, player] of people.entries()) {
      for (const person of people) await person.transport.flush();
      const result = await player.client
        .command(
          SubmitMatchMove({ gameId: 'shared-live-1', revision, uci: 'step' })
        )
        .wait();
      expect(result.kind).toBe('committed');
    }
    const live = matchRoomGame(f.server().getCommittedState());
    expect(live && matchWinners(live)).toEqual(['white', 'black']);
    const restarted = matchRoomGame(
      (await f.coldRestart()).getCommittedState()
    );
    expect(restarted && matchWinners(restarted)).toEqual(['white', 'black']);

    await f.db.transaction((tx) =>
      synchronizeLiveMatchMutation.run(
        { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
        { gameId: 'shared-live-1', requestId: 'finalize-shared' }
      )
    );
    const saved = await new MultiplayerGameRepository(f.db).byId(
      'shared-live-1'
    );
    expect(saved && matchWinners(saved)).toEqual(['white', 'black']);
    expect(saved?.white_rating_diff).toBeGreaterThan(0);
    expect(saved?.black_rating_diff).toBe(saved?.white_rating_diff ?? null);
    expect(saved?.red_rating_diff).toBeLessThan(0);
  } finally {
    await f.dispose();
  }
});

async function expectSplitMoveEvents(
  f: Fixture,
  expectedCompact: string[],
  expectedFull: string[]
) {
  const events = (await f.storage.loadEventsAfter(f.topic, 0)).map(
    (entry) => entry.event
  );
  expect(events.filter(MatchMoveCompact.is).map((e) => e.payload[1])).toEqual(
    expectedCompact
  );
  expect(
    events.filter(MatchMoveApplied.is).map((e) => e.payload.pgnDelta)
  ).toEqual(expectedFull);
}

test('compact concatenated history games cold-restore and auto-reconcile via reconcileLiveGames', async () => {
  const f = await createAuthoritativeFixture(MINI_C4, 'c4-live-1');
  try {
    const alice = await f.connect('alice');
    const bob = await f.connect('bob');
    const moves = [
      { player: alice, revision: 0, uci: '4' },
      { player: bob, revision: 1, uci: '4' },
      { player: alice, revision: 2, uci: '3' },
      { player: bob, revision: 3, uci: '3' },
    ];
    for (const step of moves) {
      await alice.transport.flush();
      await bob.transport.flush();
      const result = await step.player.client
        .command(
          SubmitMatchMove({
            gameId: 'c4-live-1',
            revision: step.revision,
            uci: step.uci,
          })
        )
        .wait();
      expect(result.kind).toBe('committed');
    }
    const beforeReconcile = await new MultiplayerGameRepository(f.db).byId(
      'c4-live-1'
    );
    expect(beforeReconcile).toMatchObject({ revision: 0, outcome: 'ongoing' });
    await expectSplitMoveEvents(f, ['4', '4', '3'], ['3']);

    const restarted = await f.coldRestart();
    expect(matchRoomGame(restarted.getCommittedState())).toMatchObject({
      revision: 4,
      pgn: '4433',
      outcome: 'black',
      reason: 'connect four',
    });

    await f.db.transaction((tx) =>
      reconcileLiveGames(
        { tx: wrapMutationDb(tx, f.env).tx, env: f.env },
        'search-reconcile'
      )
    );
    const saved = await new MultiplayerGameRepository(f.db).byId('c4-live-1');
    expect(saved).toMatchObject({
      revision: 4,
      pgn: '4433',
      outcome: 'black',
      reason: 'connect four',
    });
  } finally {
    await f.dispose();
  }
});

async function expectMixedMatchFinished(f: Fixture) {
  await f.server().readCommittedState();
  const result = matchRoomGame((await f.coldRestart()).getCommittedState());
  expect(result).toMatchObject({
    revision: 4,
    fen: 'mc:4',
    pgn: `${PGN_HEADER}1. f3 e5 2. g4 Qh4# *`,
    outcome: 'black',
    reason: 'checkmate',
  });
  await expectSplitMoveEvents(f, ['e7e5'], ['Qh4# *']);
}

test('a match survives alternating snapshot and delta writers, retries and a late opening projection', async () => {
  const gameId = 'chess-live-1';
  const f = await createAuthoritativeFixture(MINI_CHESS, gameId);
  try {
    const first = {
      ...f.seeded,
      revision: 1,
      fen: 'mc:1',
      pgn: `${PGN_HEADER}1. f3 *`,
      turn: 'bob',
    };
    const publish = async (id: string, game: typeof first) => {
      const receipt = await f.server().injectServiceCommand({
        id,
        identity: ROOM_SERVICE_IDENTITY,
        payload: MultiplayerGameChanged(game),
      });
      expect(receipt.ok).toBe(true);
    };
    await publish('snapshot-1', first);
    await f.coldRestart();
    const second = {
      identity: 'bob',
      grants: [PERMISSION.gameMultiplayerPlay],
      id: 'delta-2',
      ts: f.time.clock.now(),
      payload: SubmitMatchMove({ gameId, revision: 1, uci: 'e7e5' }),
    };
    await sendRawWireCommand(f.server(), second);
    await f.server().readCommittedState();
    const afterTwo = matchRoomGame((await f.coldRestart()).getCommittedState());
    expect(afterTwo).toMatchObject({
      revision: 2,
      fen: 'mc:2',
      pgn: `${PGN_HEADER}1. f3 e5 *`,
      turn: 'alice',
    });
    await publish('snapshot-3', {
      ...first,
      revision: 3,
      fen: 'mc:3',
      pgn: `${PGN_HEADER}1. f3 e5 2. g4 *`,
    });
    await f.coldRestart();
    const retry = await sendRawWireCommand(f.server(), second);
    expect(retry.some((frame) => frame.kind === ROOM_WIRE_KIND.committed)).toBe(
      true
    );
    await publish('late-snapshot-1', first);
    await sendRawWireCommand(f.server(), {
      ...second,
      id: 'delta-4',
      payload: SubmitMatchMove({ gameId, revision: 3, uci: 'd8h4' }),
    });
    await expectMixedMatchFinished(f);
  } finally {
    await f.dispose();
  }
});
