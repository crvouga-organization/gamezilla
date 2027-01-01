import { expect, test } from 'bun:test';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { withRoom } from '@product/game-matchmaking-client/multiplayer-room-game';
import {
  runOptimisticMatchDecision,
  runOptimisticMove,
} from '@product/game-matchmaking-client/optimistic-commands';
import { SubmitMatchMove } from '@product/game-matchmaking-shared/match-room';
import { SubmitMatchDecision } from '@product/game-matchmaking-shared/simulation-execution';
import { flush } from 'solid-js';

import {
  createHarness,
  makeGame,
  stubRoom,
  TURN_RULES,
} from './match-room-fixture';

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
