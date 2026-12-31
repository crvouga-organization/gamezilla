import { expect, test } from 'bun:test';
import { ROOM_SERVICE_IDENTITY } from '@platform/room-shared/service-identity';
import type { RoomState } from '@platform/room-shared/types';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { DecideMultiplayerGame } from '@product/game-matchmaking-shared/match-intent';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { simulationMatchRoom } from '@product/game-session-shared/simulation-match-definition';
import { MatchMoveCompact } from '@product/game-session-shared/simulation-match-input';
import { MINI_CHESS, PGN_HEADER } from './authoritative-turn-match-fixture';

const RULES = createTurnGames([MINI_CHESS.registration]);
const MODULE = simulationMatchRoom(RULES);

function makeMatchGame(overrides: Partial<MatchRoomGame> = {}): MatchRoomGame {
  return {
    id: 'game-1',
    white_id: 'alice',
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'mc:0',
    pgn: '',
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    revision: 0,
    time_control: 'mini-chess/5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: 1_000,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    rematch_of: null,
    white_rating: null,
    black_rating: null,
    red_rating: null,
    blue_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    red_rating_diff: null,
    blue_rating_diff: null,
    draw_votes: null,
    rematch_votes: null,
    setup_ready: null,
    ...overrides,
  };
}

function stateWith(game: MatchRoomGame | null): RoomState {
  const base = matchRoomModule.initial();
  return game === null ? base : { ...base, [MATCH_GAME_KEY]: game };
}

function makeCrashingModule() {
  const rules: GameRules = {
    id: 'crash-chess',
    recognizes: (fen) => fen === 'cc:0',
    initial: () => 'cc:0',
    play() {
      throw new TypeError('unexpected engine failure');
    },
    replay: () => 'cc:0',
    legal: () => ['a2a3'],
    canWin: () => true,
    moves: () => [],
  };
  return simulationMatchRoom(
    createTurnGames([
      {
        rules,
        capabilities: {
          'vs-human': {},
          matchmaking: {
            namespace: 'crash-chess/',
            notice: {
              side: (side) => side,
              ending: () => undefined,
              timeoutDraw: () => 'drawn on time',
            },
          },
          history: { record: () => '' },
        },
      },
    ])
  );
}

test('submitDoTurnMove refuses missing, mismatched, finished, paused, and non-DO games', () => {
  const move = SubmitMatchMove({ gameId: 'game-1', revision: 0, uci: 'f2f3' });
  const command = { id: 'cmd-1', ts: 2_000, payload: move };

  expect(MODULE.decide(stateWith(null), command, 'alice')).toMatchObject({
    ok: false,
    error: { code: 'CHESS_GAME_UNAVAILABLE' },
  });
  expect(
    MODULE.decide(
      stateWith(makeMatchGame({ id: 'other-game' })),
      command,
      'alice'
    )
  ).toMatchObject({ ok: false, error: { code: 'CHESS_GAME_UNAVAILABLE' } });
  expect(
    MODULE.decide(
      stateWith(makeMatchGame({ outcome: 'black', reason: 'checkmate' })),
      command,
      'alice'
    )
  ).toMatchObject({ ok: false, error: { code: 'CHESS_GAME_OVER' } });
  expect(
    MODULE.decide(
      stateWith(makeMatchGame({ paused_at_ms: 1_500 })),
      command,
      'alice'
    )
  ).toMatchObject({ ok: false, error: { code: 'CHESS_PLAY_UNAVAILABLE' } });
  expect(
    MODULE.decide(
      stateWith(makeMatchGame({ setup_ready: 'white' })),
      command,
      'alice'
    )
  ).toMatchObject({
    ok: false,
    error: { reason: 'this game cannot run moves in the room' },
  });
});

test('submitDoTurnMove clears draw offer on move and rethrows unexpected engine errors', () => {
  const withOffer = makeMatchGame({ draw_offer_by: 'bob' });
  const applied = MODULE.decide(
    stateWith(withOffer),
    {
      id: 'cmd-offer',
      ts: 2_000,
      payload: SubmitMatchMove({ gameId: 'game-1', revision: 0, uci: 'f2f3' }),
    },
    'alice'
  );
  expect(applied.ok).toBe(true);
  if (applied.ok) {
    const event = applied.events[0];
    expect(event !== undefined && MatchMoveCompact.is(event)).toBe(true);
    if (event !== undefined && MatchMoveCompact.is(event)) {
      const reduced = matchRoomGame(MODULE.reduce(stateWith(withOffer), event));
      expect(reduced?.draw_offer_by).toBe('');
      expect(reduced?.draw_revision).toBe(0);
    }
  }

  const crashingModule = makeCrashingModule();
  expect(() =>
    crashingModule.decide(
      stateWith(
        makeMatchGame({ fen: 'cc:0', time_control: 'crash-chess/5+0' })
      ),
      {
        id: 'cmd-crash',
        ts: 2_000,
        payload: SubmitMatchMove({
          gameId: 'game-1',
          revision: 0,
          uci: 'a2a3',
        }),
      },
      'alice'
    )
  ).toThrow('unexpected engine failure');
});

test('decideLiveMatch handles DO move and timeout sync', () => {
  const moveIntent = DecideMultiplayerGame({
    kind: 'move',
    gameId: 'game-1',
    actorId: 'alice',
    revision: 0,
    uci: 'f2f3',
    setups: null,
  });
  const moved = MODULE.decide(
    stateWith(makeMatchGame()),
    { id: 'dec-move', ts: 2_000, payload: moveIntent },
    ROOM_SERVICE_IDENTITY
  );
  expect(moved.ok).toBe(true);
  if (moved.ok) {
    const event = moved.events[0];
    expect(event !== undefined && MatchMoveCompact.is(event)).toBe(true);
    if (event !== undefined && MatchMoveCompact.is(event)) {
      const reduced = matchRoomGame(
        MODULE.reduce(stateWith(makeMatchGame()), event)
      );
      expect(reduced?.revision).toBe(1);
      expect(reduced?.fen).toBe('mc:1');
    }
  }

  const afterWhite = makeMatchGame({
    fen: 'mc:2',
    pgn: `${PGN_HEADER}1. f3 e5 *`,
    turn: 'alice',
    revision: 2,
    clock_at_ms: 1_000,
    white_ms: 1_000,
  });
  const timedOut = MODULE.decide(
    stateWith(afterWhite),
    {
      id: 'dec-timeout',
      ts: 10_000,
      payload: DecideMultiplayerGame({
        kind: 'resign',
        gameId: 'game-1',
        actorId: 'bob',
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(timedOut.ok).toBe(true);
  if (timedOut.ok) {
    const event = timedOut.events[0];
    expect(event !== undefined && MultiplayerGameChanged.is(event)).toBe(true);
    if (event !== undefined && MultiplayerGameChanged.is(event)) {
      expect(event.payload.outcome).toBe('black');
      expect(event.payload.reason).toBe('timeout');
    }
  }
});

test('decideLiveMatch refuses invalid DO intent, missing game, and non-DO game', () => {
  const invalid = MODULE.decide(
    stateWith(makeMatchGame()),
    {
      id: 'dec-bad',
      ts: 2_000,
      payload: DecideMultiplayerGame({
        kind: 'move',
        gameId: 'game-1',
        actorId: 'bob',
        revision: 0,
        uci: 'f2f3',
        setups: null,
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(invalid.ok).toBe(false);

  const nonDo = MODULE.decide(
    stateWith(makeMatchGame({ setup_ready: 'white' })),
    {
      id: 'dec-non-do',
      ts: 2_000,
      payload: DecideMultiplayerGame({
        kind: 'sync',
        gameId: 'game-1',
        actorId: ROOM_SERVICE_IDENTITY,
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(nonDo).toMatchObject({
    ok: false,
    error: { reason: 'this game has no live controls' },
  });

  const missing = MODULE.decide(
    stateWith(null),
    {
      id: 'dec-missing',
      ts: 2_000,
      payload: DecideMultiplayerGame({
        kind: 'sync',
        gameId: 'game-1',
        actorId: ROOM_SERVICE_IDENTITY,
      }),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(missing).toMatchObject({
    ok: false,
    error: { reason: 'this game is unavailable' },
  });
});

test('decideLiveMatch rethrows unexpected engine errors', () => {
  const crashingModule = makeCrashingModule();
  expect(() =>
    crashingModule.decide(
      stateWith(
        makeMatchGame({ fen: 'cc:0', time_control: 'crash-chess/5+0' })
      ),
      {
        id: 'dec-crash',
        ts: 2_000,
        payload: DecideMultiplayerGame({
          kind: 'move',
          gameId: 'game-1',
          actorId: 'alice',
          revision: 0,
          uci: 'a2a3',
          setups: null,
        }),
      },
      ROOM_SERVICE_IDENTITY
    )
  ).toThrow('unexpected engine failure');
});

test('preserveIncomingSnapshot accepts non-stale snapshots for DO games', () => {
  const current = makeMatchGame({ revision: 1 });
  const incoming = makeMatchGame({ revision: 2, paused_at_ms: 2_500 });
  const result = MODULE.decide(
    stateWith(current),
    {
      id: 'sync-newer',
      ts: 2_500,
      payload: MultiplayerGameChanged(incoming),
    },
    ROOM_SERVICE_IDENTITY
  );
  expect(result.ok).toBe(true);
  if (result.ok) {
    const event = result.events[0];
    expect(event !== undefined && MultiplayerGameChanged.is(event)).toBe(true);
    if (event !== undefined && MultiplayerGameChanged.is(event)) {
      expect(event.payload.revision).toBe(2);
      expect(event.payload.paused_at_ms).toBe(2_500);
    }
  }
});
