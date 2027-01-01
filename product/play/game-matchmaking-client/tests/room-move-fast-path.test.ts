import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import type {
  CommandReceipt,
  CommandResult,
  RoomStatus,
} from '@platform/room-client/room-client';
import type { RoomState } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { withRoom } from '@product/game-matchmaking-client/multiplayer-room-game';
import {
  type OptimisticCommandPort,
  type OptimisticReadPort,
  runOptimisticMatchDecision,
  runOptimisticMove,
} from '@product/game-matchmaking-client/optimistic-commands';
import {
  applyOptimisticGame,
  createOptimisticMatchmaking,
} from '@product/game-matchmaking-client/optimistic-matchmaking';
import type { MatchRoomMovePort } from '@product/game-matchmaking-client/optimistic-search-requests';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  SubmitMatchMove,
} from '@product/game-matchmaking-shared/match-room';
import { SubmitMatchDecision } from '@product/game-matchmaking-shared/simulation-execution';
import { createRoot, createSignal, flush } from 'solid-js';

function makeGame(overrides: Partial<MultiplayerGame> = {}): MultiplayerGame {
  return {
    id: 'game-1',
    white_id: 'alice',
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'turn:white:0',
    pgn: '',
    revision: 0,
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    time_control: 'fixture/5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: 1_000,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    draw_votes: null,
    rematch_votes: null,
    rematch_of: null,
    white_rating: '1500?',
    black_rating: '1500?',
    red_rating: null,
    blue_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    red_rating_diff: null,
    blue_rating_diff: null,
    setup_ready: null,
    ...overrides,
  };
}

const TURN_RULES: GameRules = {
  id: 'fixture',
  recognizes: (fen) => fen.startsWith('turn:'),
  initial: () => 'turn:white:0',
  replay: () => 'turn:white:0',
  legal: () => ['step', 'mate'],
  canWin: () => true,
  moves: () => [],
  play(_fen, action, pgn) {
    if (action === 'step')
      return {
        position: 'turn:black:1',
        history: `${pgn} step`.trim(),
        turn: 'black',
        label: 'step',
        winner: null,
        reason: null,
      };
    if (action === 'mate')
      return {
        position: 'turn:ended:1',
        history: `${pgn} mate`.trim(),
        turn: 'black',
        label: 'mate',
        winner: 'white',
        reason: 'checkmate',
      };
    return null;
  },
};

function stubRoom(options: {
  readonly connected?: boolean;
  readonly synced?: boolean;
  readonly game: MatchRoomGame | null;
  readonly onCommand: (
    payload: Message,
    setGame: (next: MatchRoomGame) => void
  ) => CommandResult;
}): {
  readonly room: MatchRoomMovePort;
  readonly commands: Message[];
} {
  let state: RoomState =
    options.game === null ? {} : { [MATCH_GAME_KEY]: options.game };
  const commands: Message[] = [];
  const status: RoomStatus = {
    isConnected: options.connected ?? true,
    isSynced: options.synced ?? true,
    hasRoster: true,
    hasSyncedState: true,
    lastError: null,
    closed: false,
  };
  const room: MatchRoomMovePort = {
    status: { read: () => status },
    state: { read: () => state },
    command: (payload: Message): CommandReceipt => {
      commands.push(payload);
      const result = options.onCommand(payload, (next) => {
        state = { [MATCH_GAME_KEY]: next };
      });
      return { id: 'cmd-1', error: null, wait: async () => result };
    },
  };
  return { room, commands };
}

function createHarness(options: {
  readonly game: MultiplayerGame;
  readonly room?: MatchRoomMovePort | null;
  readonly standalone?: boolean;
}) {
  const sent: { readonly name: string; readonly args: unknown }[] = [];
  return createRoot((dispose) => {
    const [rawGame] = createSignal<MultiplayerGame | null>(options.game);
    const optimistic = createOptimisticMatchmaking();
    let seq = 0;
    const reads: OptimisticReadPort = {
      myId: () => 'alice',
      rawGame,
      rawSearch: () => null,
    };
    const commands: OptimisticCommandPort = {
      send: async (mutation, args) => {
        sent.push({ name: mutation.name, args });
      },
      spaceId: () => (options.standalone ? undefined : 'space-1'),
      requestId: () => `req-${++seq}`,
      online: () => true,
      now: () => 5_000,
      refresh: async () => undefined,
      room: () => options.room ?? null,
      control: async () => ({
        ...(options.standalone ? {} : { spaceId: 'space-1' }),
        spaceControl: { clientId: 'alice-phone', token: 'tok-1' },
      }),
      optimistic,
    };
    const game = () => applyOptimisticGame(rawGame(), optimistic.game());
    return { reads, commands, sent, game, dispose };
  });
}

test('sends SubmitMatchMove over WebSocket with 0 HTTP mutations for open turn games', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame();
  const { room, commands } = stubRoom({
    game: initial,
    onCommand: (_payload, setGame) => {
      setGame({
        ...initial,
        revision: 1,
        fen: 'turn:black:1',
        pgn: 'step',
        turn: 'bob',
      });
      return { kind: 'committed', entries: [], throughSeq: 1 };
    },
  });
  const h = createHarness({ game: initial, room });
  try {
    const outcome = await runOptimisticMove(h.reads, h.commands, rules, 'step');
    expect(outcome).toEqual({ optimisticApplied: true, ok: true });
    expect(commands).toEqual([
      SubmitMatchMove({ gameId: 'game-1', revision: 0, uci: 'step' }),
    ]);
    expect(h.sent).toEqual([]);
  } finally {
    h.dispose();
  }
});

test('triggers synchronizeLiveMatchMutation once when a room move ends the game', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame();
  const { room } = stubRoom({
    game: initial,
    onCommand: (_payload, setGame) => {
      setGame({
        ...initial,
        revision: 1,
        fen: 'turn:ended:1',
        pgn: 'mate',
        turn: '',
        outcome: 'white',
        reason: 'checkmate',
      });
      return { kind: 'committed', entries: [], throughSeq: 1 };
    },
  });
  const h = createHarness({ game: initial, room });
  try {
    const outcome = await runOptimisticMove(h.reads, h.commands, rules, 'mate');
    expect(outcome).toEqual({ optimisticApplied: true, ok: true });
    expect(h.sent).toEqual([
      {
        name: 'synchronizeLiveMatch',
        args: { gameId: 'game-1', requestId: 'req-1' },
      },
    ]);
  } finally {
    h.dispose();
  }
});

test('rolls back optimistic move when the room refuses SubmitMatchMove', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame();
  const { room } = stubRoom({
    game: initial,
    onCommand: () => ({
      kind: 'refused',
      source: 'server',
      error: { type: ROOM_ERROR_TYPE.conflict, reason: 'illegal move' },
    }),
  });
  const h = createHarness({ game: initial, room });
  try {
    const outcome = await runOptimisticMove(h.reads, h.commands, rules, 'step');
    flush();
    expect(outcome).toEqual({ optimisticApplied: true, ok: false });
    expect(h.game()?.fen).toBe('turn:white:0');
    expect(h.sent).toEqual([]);
  } finally {
    h.dispose();
  }
});

test('falls back to playMultiplayerMoveMutation when room is disconnected or game uses setups', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame();
  const offline = stubRoom({
    connected: false,
    game: initial,
    onCommand: () => ({ kind: 'committed', entries: [], throughSeq: 1 }),
  });
  const h1 = createHarness({ game: initial, room: offline.room });
  try {
    const outcome = await runOptimisticMove(
      h1.reads,
      h1.commands,
      rules,
      'step'
    );
    expect(outcome.ok).toBe(true);
    expect(offline.commands).toEqual([]);
    expect(h1.sent.map((entry) => entry.name)).toEqual(['playMultiplayerMove']);
  } finally {
    h1.dispose();
  }

  const setupGame = makeGame({ setup_ready: 'white,black' });
  const ready = stubRoom({
    game: setupGame,
    onCommand: () => ({ kind: 'committed', entries: [], throughSeq: 1 }),
  });
  const h2 = createHarness({ game: setupGame, room: ready.room });
  try {
    const outcome = await runOptimisticMove(
      h2.reads,
      h2.commands,
      rules,
      'step'
    );
    expect(outcome.ok).toBe(true);
    expect(ready.commands).toEqual([]);
    expect(h2.sent.map((entry) => entry.name)).toEqual(['playMultiplayerMove']);
  } finally {
    h2.dispose();
  }
});

// regression: daily-move-tells-nobody-it-is-their-turn
test('a daily move is saved as it is made, so the other person is told it is their turn', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const daily = makeGame({ time_control: 'fixture/1d' });
  const ready = stubRoom({
    game: daily,
    onCommand: () => ({ kind: 'committed', entries: [], throughSeq: 1 }),
  });
  const h = createHarness({ game: daily, room: ready.room });
  try {
    const outcome = await runOptimisticMove(h.reads, h.commands, rules, 'step');
    expect(outcome.ok).toBe(true);
    expect(ready.commands).toEqual([]);
    expect(h.sent.map((entry) => entry.name)).toEqual(['playMultiplayerMove']);
  } finally {
    h.dispose();
  }
});

test('routes draw offers and declines over WebSocket with 0 HTTP mutations and shows draw_revision in withRoom', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame({ revision: 2 });
  const { room, commands } = stubRoom({
    game: initial,
    onCommand: (_payload, setGame) => {
      setGame({
        ...initial,
        draw_offer_by: 'alice',
        draw_revision: 1,
      });
      return { kind: 'committed', entries: [], throughSeq: 1 };
    },
  });
  const h = createHarness({ game: initial, room });
  let fallbacks = 0;
  try {
    await runOptimisticMatchDecision(h.reads, h.commands, rules, {
      kind: 'offer-draw',
      fallback: async () => {
        fallbacks += 1;
      },
    });
    expect(fallbacks).toBe(0);
    expect(h.sent).toEqual([]);
    expect(commands).toEqual([
      SubmitMatchDecision({
        gameId: 'game-1',
        kind: 'offer-draw',
        spaceId: 'space-1',
        spaceControl: { clientId: 'alice-phone', token: 'tok-1' },
      }),
    ]);
    expect(
      withRoom(initial, {
        ...initial,
        draw_offer_by: 'alice',
        draw_revision: 1,
      }).draw_offer_by
    ).toBe('alice');
  } finally {
    h.dispose();
  }
});

test('routes terminal resign over WS and triggers synchronizeLiveMatch once', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame({ revision: 2 });
  const resignRoom = stubRoom({
    game: initial,
    onCommand: (_payload, setGame) => {
      setGame({
        ...initial,
        revision: 3,
        turn: '',
        outcome: 'black',
        reason: 'resignation',
      });
      return { kind: 'committed', entries: [], throughSeq: 1 };
    },
  });
  const h1 = createHarness({ game: initial, room: resignRoom.room });
  try {
    await runOptimisticMatchDecision(h1.reads, h1.commands, rules, {
      kind: 'resign',
      fallback: async () => {
        throw new Error('should not fall back');
      },
    });
    expect(h1.sent).toEqual([
      {
        name: 'synchronizeLiveMatch',
        args: { gameId: 'game-1', requestId: 'req-1' },
      },
    ]);
  } finally {
    h1.dispose();
  }
});

test('refuses real WS decision errors without HTTP fallback and falls back only on missing room', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame({ revision: 2 });
  const pausedRoom = stubRoom({
    game: initial,
    onCommand: () => ({
      kind: 'refused',
      source: 'server',
      error: {
        type: ROOM_ERROR_TYPE.conflict,
        code: 'CHESS_PLAY_UNAVAILABLE',
        reason: 'Multiplayer game is temporarily unavailable.',
      },
    }),
  });
  const h2 = createHarness({ game: initial, room: pausedRoom.room });
  let fallbackCalled = false;
  try {
    await expect(
      runOptimisticMatchDecision(h2.reads, h2.commands, rules, {
        kind: 'resign',
        fallback: async () => {
          fallbackCalled = true;
        },
      })
    ).rejects.toThrow('Multiplayer game is temporarily unavailable.');
    expect(fallbackCalled).toBe(false);
  } finally {
    h2.dispose();
  }

  const missingRoom = stubRoom({
    game: initial,
    onCommand: () => ({
      kind: 'refused',
      source: 'server',
      error: {
        type: ROOM_ERROR_TYPE.conflict,
        code: 'CHESS_GAME_UNAVAILABLE',
        reason: 'this game is unavailable',
      },
    }),
  });
  const h3 = createHarness({ game: initial, room: missingRoom.room });
  try {
    await runOptimisticMatchDecision(h3.reads, h3.commands, rules, {
      kind: 'abort',
      fallback: async () => {
        fallbackCalled = true;
      },
    });
    expect(fallbackCalled).toBe(true);
  } finally {
    h3.dispose();
  }
});

test('routes standalone SubmitMatchDecision over WebSocket with omitted spaceId and omits spaceId on mutation fallback', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame({ revision: 2 });
  const { room, commands } = stubRoom({
    game: initial,
    onCommand: (_payload, setGame) => {
      setGame({ ...initial, draw_offer_by: 'alice', draw_revision: 1 });
      return { kind: 'committed', entries: [], throughSeq: 1 };
    },
  });
  const h = createHarness({ game: initial, room, standalone: true });
  try {
    await runOptimisticMatchDecision(h.reads, h.commands, rules, {
      kind: 'offer-draw',
      fallback: async () => {
        throw new Error('should not fall back');
      },
    });
    expect(h.sent).toEqual([]);
    expect(commands).toEqual([
      SubmitMatchDecision({
        gameId: 'game-1',
        kind: 'offer-draw',
        spaceControl: { clientId: 'alice-phone', token: 'tok-1' },
      }),
    ]);
    const offline = stubRoom({
      connected: false,
      game: initial,
      onCommand: () => ({ kind: 'committed', entries: [], throughSeq: 1 }),
    });
    await runOptimisticMove(
      h.reads,
      { ...h.commands, room: () => offline.room },
      rules,
      'step'
    );
    expect(h.sent).toEqual([
      {
        name: 'playMultiplayerMove',
        args: {
          gameId: 'game-1',
          revision: 2,
          uci: 'step',
          requestId: 'req-1',
        },
      },
    ]);
  } finally {
    h.dispose();
  }
});

test('a decision the room refuses for another device goes to the server, which can move control here', async () => {
  const rules = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);
  const initial = makeGame({ revision: 2 });
  const { room } = stubRoom({
    game: initial,
    onCommand: () => ({
      kind: 'refused',
      source: 'server',
      error: {
        type: ROOM_ERROR_TYPE.conflict,
        code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
        reason: 'Use this device before changing the game.',
      },
    }),
  });
  for (const standalone of [true, false]) {
    const h = createHarness({ game: initial, room, standalone });
    let sentToServer = false;
    try {
      const decided = runOptimisticMatchDecision(h.reads, h.commands, rules, {
        kind: 'resign',
        fallback: async () => {
          sentToServer = true;
        },
      });
      if (standalone) await decided;
      else await expect(decided).rejects.toThrow('Use this device');
      expect(sentToServer).toBe(standalone);
    } finally {
      h.dispose();
    }
  }
});
