import { expect, test } from 'bun:test';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import {
  createTurnGames,
  type GamePositionRules,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { defineSimulation } from '@platform/turn-game-shared/game-simulation';
import {
  applyPgnDelta,
  computePgnDelta,
  encodePgnDelta,
  isDoAuthoritativeTurnGame,
  MATCH_NOT_IN_ROOM,
} from '@product/game-matchmaking-shared/match-intent';
import {
  MatchMoveApplied,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import {
  MATCH_SEAT_CONTROLS_KEY,
  readMatchSeatControls,
  SeatControlChanged,
  SubmitMatchDecision,
} from '@product/game-matchmaking-shared/simulation-execution';

const accepted: MatchRoomGame = {
  id: 'accepted-match',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'accepted-position',
  pgn: '',
  revision: 1,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  paused_at_ms: null,
};
async function deliver(
  state: RoomState,
  game: MatchRoomGame,
  identity = ROOM_SERVICE_IDENTITY
) {
  const result = await matchRoomModule.decide(
    state,
    { id: 'delivery', ts: 0, payload: MultiplayerGameChanged(game) },
    identity
  );
  if (!result.ok) return { result, state };
  return {
    result,
    state: result.events.reduce(
      (current, event) => matchRoomModule.reduce(current, event),
      state
    ),
  };
}

test('room peers cannot forge an accepted game snapshot, including matched players', async () => {
  const state = (await deliver({}, accepted)).state;
  for (const identity of ['alice', 'bob', 'guest']) {
    const attempted = await deliver(
      state,
      { ...accepted, revision: 999, outcome: 'white' },
      identity
    );
    expect(attempted.result.ok).toBe(false);
    expect(matchRoomGame(attempted.state)).toEqual(accepted);
  }
});

test('delayed snapshots cannot undo accepted moves or a same-position resignation', async () => {
  const state = (await deliver({}, accepted)).state;
  const finished = {
    ...accepted,
    outcome: 'white' as const,
    turn: '',
    reason: 'resignation',
  };
  const finalState = (await deliver(state, finished)).state;
  expect(matchRoomGame((await deliver(finalState, accepted)).state)).toEqual(
    finished
  );
  expect(
    matchRoomGame(
      (await deliver(finalState, { ...accepted, revision: 0 })).state
    )
  ).toEqual(finished);
  expect(
    matchRoomGame(
      (
        await deliver(finalState, {
          ...accepted,
          id: 'different-match',
          revision: 2,
        })
      ).state
    )
  ).toEqual(finished);
});

test('a late snapshot of the same position cannot undo a seat change, and a later one still applies', async () => {
  const before = (await deliver({}, accepted)).state;
  const handed = { ...accepted, stand_ins: 'white', seat_changes: 1 };
  const afterHandOver = (await deliver(before, handed)).state;
  expect(matchRoomGame((await deliver(afterHandOver, accepted)).state)).toEqual(
    handed
  );
  const takenBack = { ...accepted, stand_ins: null, seat_changes: 2 };
  const afterTakeBack = (await deliver(afterHandOver, takenBack)).state;
  expect(matchRoomGame(afterTakeBack)).toEqual(takenBack);
  expect(matchRoomGame((await deliver(afterTakeBack, handed)).state)).toEqual(
    takenBack
  );
});

// regression: chess-match-room-erased-identity
test('identity erasure refreshes a finished room without reopening the game', async () => {
  const finished = {
    ...accepted,
    outcome: 'black' as const,
    reason: 'account deletion',
    turn: '',
  };
  const state = (await deliver({}, finished)).state;
  const erased = { ...finished, white_id: 'deleted:accepted-match:white' };
  const erasedState = (await deliver(state, erased)).state;
  expect(matchRoomGame(erasedState)).toEqual(erased);
  expect(matchRoomGame((await deliver(erasedState, finished)).state)).toEqual(
    erased
  );
});

test('compact PGN delta encoding and application reconstruct exact PGN across formats', () => {
  expect(computePgnDelta('', '1. e4')).toBe('1. e4');
  expect(computePgnDelta('1. e4', '1. e4 e5')).toBe('e5');
  expect(applyPgnDelta('1. e4', 'e5')).toBe('1. e4 e5');

  const chess1 = '[Event "?"]\n\n1. f3 *';
  const chess2 = '[Event "?"]\n\n1. f3 e5 *';
  const chessDelta = encodePgnDelta(chess1, chess2);
  expect(chessDelta).toEqual({ pgnDelta: 'e5 *', pgnMode: 'trim-star' });
  expect(applyPgnDelta(chess1, chessDelta.pgnDelta, chessDelta.pgnMode)).toBe(
    chess2
  );

  const c4Delta = encodePgnDelta('4', '44');
  expect(c4Delta).toEqual({ pgnDelta: '4', pgnMode: 'concat' });
  expect(applyPgnDelta('4', c4Delta.pgnDelta, c4Delta.pgnMode)).toBe('44');

  const replaced = encodePgnDelta('abc', 'xyz');
  expect(replaced).toEqual({ pgnDelta: 'xyz', pgnMode: 'replace' });
  expect(applyPgnDelta('abc', replaced.pgnDelta, replaced.pgnMode)).toBe('xyz');
  expect(applyPgnDelta(' *', '1. e4 *', 'trim-star')).toBe('1. e4 *');
  expect(applyPgnDelta('1. e4 *', '', 'trim-star')).toBe('1. e4');
  expect(applyPgnDelta('', '1. e4')).toBe('1. e4');
  expect(applyPgnDelta('1. e4', '')).toBe('1. e4');
});

test('MatchMoveApplied ignores missing, mismatched, and unknown events', async () => {
  const initial = (await deliver({}, { ...accepted, revision: 0, pgn: '' }))
    .state;
  const moveDelta = {
    id: accepted.id,
    revision: 1,
    fen: 'pos-1',
    pgnDelta: '1. e4',
    turn: 'bob',
    outcome: 'ongoing' as const,
    reason: null,
  };
  expect(matchRoomModule.reduce({}, MatchMoveApplied(moveDelta))).toEqual({});
  expect(
    matchRoomModule.reduce(
      initial,
      MatchMoveApplied({ ...moveDelta, id: 'other-match' })
    )
  ).toBe(initial);
  expect(
    matchRoomModule.reduce(
      initial,
      SubmitMatchMove({ gameId: accepted.id, revision: 0, uci: 'e2e4' })
    )
  ).toBe(initial);
});

test('MatchMoveApplied reduce updates state and optional fields while resisting stale snapshots', async () => {
  const initial = (await deliver({}, { ...accepted, revision: 0, pgn: '' }))
    .state;
  const afterOne = matchRoomModule.reduce(
    initial,
    MatchMoveApplied({
      id: accepted.id,
      revision: 1,
      fen: 'pos-1',
      pgnDelta: '1. e4',
      turn: 'bob',
      outcome: 'ongoing',
      reason: null,
      white_ms: 299_000,
      red_ms: 100_000,
      blue_ms: 100_000,
      clock_at_ms: 500,
      draw_offer_by: 'alice',
      draw_votes: 'white',
    })
  );
  const afterTwo = matchRoomModule.reduce(
    afterOne,
    MatchMoveApplied({
      id: accepted.id,
      revision: 2,
      fen: 'pos-2',
      pgnDelta: 'e5',
      turn: 'alice',
      outcome: 'ongoing',
      reason: null,
      black_ms: 298_000,
    })
  );
  expect(matchRoomGame(afterTwo)).toMatchObject({
    revision: 2,
    fen: 'pos-2',
    pgn: '1. e4 e5',
    turn: 'alice',
    white_ms: 299_000,
    black_ms: 298_000,
    red_ms: 100_000,
    blue_ms: 100_000,
    clock_at_ms: 500,
    draw_offer_by: 'alice',
    draw_votes: 'white',
  });
  for (const revision of [1, 2, 4]) {
    const outOfOrder = MatchMoveApplied({
      id: accepted.id,
      revision,
      fen: 'other-position',
      pgnDelta: 'e5',
      turn: 'bob',
      outcome: 'ongoing',
      reason: null,
    });
    expect(matchRoomModule.reduce(afterTwo, outOfOrder)).toBe(afterTwo);
  }
  const stale = await deliver(afterTwo, { ...accepted, revision: 1 });
  expect(matchRoomGame(stale.state)?.revision).toBe(2);
  expect(matchRoomGame(stale.state)?.pgn).toBe('1. e4 e5');
});

test('a match adds nothing to its log when it is told what it knows', async () => {
  const seeded = await deliver({}, accepted);
  expect(seeded.result).toEqual({
    ok: true,
    events: [MultiplayerGameChanged(accepted)],
  });
  const later = { ...accepted, revision: accepted.revision + 1 };
  const nothingNew: HandleResult = { ok: true, events: [] };
  expect((await deliver(seeded.state, accepted)).result).toEqual(nothingNew);
  const { state } = await deliver(seeded.state, later);
  expect(matchRoomGame(state)).toEqual(later);
  for (const known of [later, accepted])
    expect((await deliver(state, known)).result).toEqual(nothingNew);
});

const OPEN_TURN_RULES: GameRules = {
  id: 'open-turn',
  recognizes: (fen) => fen.startsWith('open:'),
  initial: () => 'open:0',
  play: () => null,
  replay: () => 'open:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const HAND_TURN_RULES: GameRules = {
  ...OPEN_TURN_RULES,
  id: 'hand-turn',
  recognizes: (fen) => fen.startsWith('hand:'),
  initial: () => 'hand:0',
  hands: {
    deal: () => 'deck',
    hand: () => 'cards',
    proposals: () => [],
    resolve: () => ({ action: 'draw', hidden: 'deck' }),
  },
};

const SETUP_TURN_RULES: GameRules = {
  ...OPEN_TURN_RULES,
  id: 'setup-turn',
  recognizes: (fen) => fen.startsWith('setup:'),
  initial: () => 'setup:0',
  setup: {
    accept: (value) => value,
    random: () => 'ok',
    resolve: (_position, proposal) => proposal,
  },
};

const SIM_POSITION_RULES: GamePositionRules = {
  id: 'sim-game',
  recognizes: (fen) => fen.startsWith('sim:'),
  initial: () => 'sim:0',
};

const STUB_SIMULATION = defineSimulation<number, number>(
  {
    initialize: () => 0,
    step: (state) => state,
    parseInput: (value) => (typeof value === 'number' ? value : null),
    result: () => null,
  },
  {
    encode: (state) => String(state),
    decode: (encoded) => Number(encoded),
  },
  {
    tickRate: 30,
    snapshotRate: 15,
    maxCatchUpTicks: 4,
    maxQueuedInputs: 16,
    maxInputLeadTicks: 4,
  },
  {
    presentation: {
      interpolate: (_previous, current) => current,
      settle: (_state, _shown, corrected) => corrected,
    },
  }
);

test('isDoAuthoritativeTurnGame excludes setup, simulation, non-turn, and hidden-hand games while admitting open turn games', () => {
  const rules = createTurnGames([
    { rules: OPEN_TURN_RULES, capabilities: {} },
    { rules: HAND_TURN_RULES, capabilities: {} },
    { rules: SETUP_TURN_RULES, capabilities: {} },
    {
      rules: SIM_POSITION_RULES,
      simulation: STUB_SIMULATION,
      capabilities: {},
    },
  ]);
  expect(
    isDoAuthoritativeTurnGame({ fen: 'open:0', setup_ready: null }, rules)
  ).toBe(true);
  expect(
    isDoAuthoritativeTurnGame({ fen: 'open:0', setup_ready: 'white' }, rules)
  ).toBe(false);
  expect(
    isDoAuthoritativeTurnGame({ fen: 'hand:0', setup_ready: null }, rules)
  ).toBe(false);
  expect(
    isDoAuthoritativeTurnGame({ fen: 'setup:0', setup_ready: null }, rules)
  ).toBe(false);
  expect(
    isDoAuthoritativeTurnGame({ fen: 'sim:0', setup_ready: null }, rules)
  ).toBe(false);
  expect(
    isDoAuthoritativeTurnGame(
      { fen: 'open:0', setup_ready: null },
      { ...rules, turnsForPosition: () => undefined }
    )
  ).toBe(false);
});

test('SubmitMatchMove validates the active turn in matchRoomModule.decide', async () => {
  const initial = (await deliver({}, accepted)).state;
  const okClient = await matchRoomModule.decide(
    initial,
    {
      id: 'm1',
      ts: 1,
      payload: SubmitMatchMove({
        gameId: accepted.id,
        revision: 1,
        uci: 'e7e5',
      }),
    },
    'bob'
  );
  expect(okClient).toEqual({ ok: true, events: [] });
  const wrongTurn = await matchRoomModule.decide(
    initial,
    {
      id: 'm2',
      ts: 1,
      payload: SubmitMatchMove({
        gameId: accepted.id,
        revision: 1,
        uci: 'e2e4',
      }),
    },
    'alice'
  );
  expect(wrongTurn.ok).toBe(false);
});

test('a decision about the match in the room is left for the server to settle', async () => {
  const room = (await deliver({}, accepted)).state;
  const decide = (gameId: string) =>
    matchRoomModule.decide(
      room,
      {
        id: `decide-${gameId}`,
        ts: 1,
        payload: SubmitMatchDecision({
          gameId,
          kind: 'resign',
          spaceId: 'alice-space',
        }),
      },
      'alice'
    );
  expect(await decide(accepted.id)).toEqual({ ok: true, events: [] });
  expect(await decide('another-match')).toMatchObject({
    ok: false,
    error: { code: MATCH_NOT_IN_ROOM },
  });
});

test('SeatControlChanged is service-only, hashed, and stores no raw token', () => {
  const hashA = 'a'.repeat(64);
  const msg = {
    ownerId: 'alice',
    clientId: 'phone',
    tokenHash: hashA,
    epoch: 2,
  };
  for (const caller of ['alice', 'bob', 'guest', ROOM_PRESENCE_IDENTITY]) {
    expect(
      matchRoomModule.decide(
        {},
        { id: 'sc-deny', ts: 1, payload: SeatControlChanged(msg) },
        caller
      ).ok
    ).toBe(false);
  }
  const acceptedCmd = matchRoomModule.decide(
    {},
    { id: 'sc-1', ts: 1, payload: SeatControlChanged(msg) },
    ROOM_SERVICE_IDENTITY
  );
  expect(acceptedCmd).toEqual({ ok: true, events: [SeatControlChanged(msg)] });
  const state = matchRoomModule.reduce({}, SeatControlChanged(msg));
  expect(readMatchSeatControls(state)).toEqual({
    alice: { clientId: 'phone', tokenHash: hashA, epoch: 2 },
  });
  expect(JSON.stringify(state)).not.toContain('"token"');
  expect(readMatchSeatControls({})).toEqual({});
  expect(
    readMatchSeatControls({ [MATCH_SEAT_CONTROLS_KEY]: { alice: 'bad' } })
  ).toEqual({});
});

test('SeatControlChanged ignores stale or equal epochs and accepts higher epochs', () => {
  const msg = {
    ownerId: 'alice',
    clientId: 'phone',
    tokenHash: 'a'.repeat(64),
    epoch: 2,
  };
  const hashB = 'b'.repeat(64);
  const state = matchRoomModule.reduce({}, SeatControlChanged(msg));
  for (const staleEpoch of [1, 2]) {
    const stale = {
      ...msg,
      clientId: 'old',
      tokenHash: hashB,
      epoch: staleEpoch,
    };
    expect(
      matchRoomModule.decide(
        state,
        { id: 'sc-stale', ts: 2, payload: SeatControlChanged(stale) },
        ROOM_SERVICE_IDENTITY
      )
    ).toEqual({ ok: true, events: [] });
    expect(matchRoomModule.reduce(state, SeatControlChanged(stale))).toBe(
      state
    );
  }
  const newer = { ...msg, clientId: 'tablet', tokenHash: hashB, epoch: 3 };
  const advanced = matchRoomModule.reduce(state, SeatControlChanged(newer));
  expect(readMatchSeatControls(advanced)['alice']).toEqual({
    clientId: 'tablet',
    tokenHash: hashB,
    epoch: 3,
  });
});

test('SeatControlChanged rejects non-hex hashes, bad epochs, raw tokens, and unsafe owner keys', () => {
  const msg = {
    ownerId: 'alice',
    clientId: 'phone',
    tokenHash: 'a'.repeat(64),
    epoch: 2,
  };
  for (const invalid of [
    { ...msg, tokenHash: 'raw-token' },
    { ...msg, tokenHash: 'A'.repeat(64) },
    { ...msg, tokenHash: 'a'.repeat(63) },
    { ...msg, epoch: 0 },
    { ...msg, epoch: -1 },
    { ...msg, token: 'secret' },
    { ...msg, ownerId: '__proto__' },
  ]) {
    const envelope = { type: SeatControlChanged.type, payload: invalid };
    expect(SeatControlChanged.is(envelope)).toBe(false);
    expect(
      matchRoomModule.decide(
        {},
        { id: 'sc-bad', ts: 1, payload: envelope },
        ROOM_SERVICE_IDENTITY
      ).ok
    ).toBe(false);
  }
});
