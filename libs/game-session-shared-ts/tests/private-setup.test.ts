import { expect, test } from 'bun:test';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import {
  ChangeGameSession,
  PlayGameSessionBot,
} from '@libs/game-session-shared-ts/game-session-commands';
import { soloGameSession } from '@libs/game-session-shared-ts/game-session-local';
import {
  GameSessionSetupChosen,
  GameSessionSetupsAttr,
  ownGameSessionSetup,
} from '@libs/game-session-shared-ts/game-session-setup';
import {
  type GameSession,
  GameSessionsAttr,
  gameSessionAwaitingSetup,
} from '@libs/game-session-shared-ts/game-session-state';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import {
  createSpaceModule,
  type SpaceModule,
} from '@libs/spaces-shared-ts/space-module';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Message } from '@pkgs/message-shared-ts/message';
import { ROOM_SCHEDULER_IDENTITY } from '@pkgs/room-root-shared-ts/builtin';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { commandSequence } from './command-sequence';
import { bots as raceBots, rules as raceRules } from './reference-game';
import { secretPickBots, secretPickRules } from './secret-pick';

const secretPick = defineGame({
  rules: secretPickRules,
  capabilities: { 'vs-human': {}, 'vs-bot': { bots: secretPickBots } },
  turnAutomation: {
    choose: () => null,
    perform: () => Promise.resolve(),
    arrange: () => Promise.resolve(),
  },
});
const race = defineGame({
  rules: raceRules,
  capabilities: { 'vs-human': {}, 'vs-bot': { bots: raceBots } },
  turnAutomation: {
    choose: () => null,
    perform: () => Promise.resolve(),
  },
});

function spaceModule(authority: boolean): SpaceModule {
  return createSpaceModule(
    assertRoomModuleName('secret-room'),
    [secretPick, race],
    {
      now: () => 0,
      random: () => 0.5,
      authority,
    }
  );
}
const ROOM = spaceModule(true);
const DEVICE = spaceModule(false);

function space(game: string): RoomState {
  return {
    ...ROOM.initial(),
    ...GamesRoomAttr.selected(game),
    ...SpaceMembersRoomAttr.seats({
      alice: { joinedAt: '2026-10-15' },
      bob: { joinedAt: '2026-10-15' },
    }),
  };
}

const nextCommandId = commandSequence('c');
function command(state: RoomState, input: GameSessionInput): Message {
  const game = GameSessionsAttr.from(state).current;
  return ChangeGameSession({
    ...input,
    gameId: game?.id ?? null,
    revision: game?.revision ?? 0,
  });
}

function handle(
  module: SpaceModule,
  state: RoomState,
  as: string,
  payload: Message
): HandleResult {
  return module.decide(state, { id: nextCommandId(), ts: 1000, payload }, as);
}

function handleAt(
  state: RoomState,
  as: string,
  payload: Message,
  ts: number
): HandleResult {
  return ROOM.decide(state, { id: nextCommandId(), ts, payload }, as);
}

function decide(
  state: RoomState,
  as: string,
  input: GameSessionInput,
  ts = 1000
): RoomState {
  const result = handleAt(state, as, command(state, input), ts);
  if (!result.ok)
    throw new Error(`${as} ${input.operation}: ${reason(result)}`);
  return result.events.reduce((s, e) => ROOM.reduce(s, e), state);
}

function current(state: RoomState): GameSession {
  const game = GameSessionsAttr.from(state).current;
  if (game === null) throw new Error('no game session');
  return game;
}

function reason(result: HandleResult): string {
  return result.ok ? '' : 'reason' in result.error ? result.error.reason : '';
}

function twoPeople(): RoomState {
  const created = decide(space('secret-pick'), 'alice', {
    operation: 'create',
    mode: 'vs-human',
  });
  return decide(created, 'bob', { operation: 'claim', side: 'black' });
}

function placing(): RoomState {
  let state = decide(twoPeople(), 'alice', { operation: 'ready' });
  state = decide(state, 'bob', { operation: 'ready' });
  return decide(state, 'alice', { operation: 'start' });
}

function underWay(): RoomState {
  const state = decide(placing(), 'alice', { operation: 'setup', setup: 'n3' });
  return decide(state, 'bob', { operation: 'setup', setup: 'n7' });
}

test('starting a game enters the active setup phase before moves can be played', () => {
  const state = placing();
  expect(current(state).status).toBe('active');
  expect(current(state).setupReady).toEqual([]);
  expect(gameSessionAwaitingSetup(current(state))).toBe(true);
  expect(
    reason(
      handle(
        ROOM,
        state,
        'alice',
        command(state, { operation: 'move', uci: 'g7', ply: 0 })
      )
    )
  ).toBe('every side chooses a setup first');
  expect(
    reason(handle(ROOM, state, 'alice', command(state, { operation: 'offer' })))
  ).toBe('every side chooses a setup first');
  const { setupReady: _legacy, ...legacyGame } = current(state);
  const legacyState: RoomState = {
    ...state,
    ...GameSessionsAttr({
      ...GameSessionsAttr.from(state),
      current: legacyGame,
    }),
  };
  expect(
    reason(
      handle(
        ROOM,
        legacyState,
        'alice',
        command(legacyState, { operation: 'setup', setup: 'n3' })
      )
    )
  ).toBe('your setup is already chosen');
});

test('a setup is chosen during the opening play phase and is read by its person alone', () => {
  const state = placing();
  const result = handle(
    ROOM,
    state,
    'alice',
    command(state, { operation: 'setup', setup: 'n3' })
  );
  if (!result.ok) throw new Error('refused');
  const [changed, chosen] = result.events;
  expect(GameSessionSetupChosen.is(present(chosen, 'chosen'))).toBe(true);
  expect(ROOM.audience?.(present(chosen, 'chosen'))).toEqual(['alice']);
  expect(ROOM.audience?.(present(changed, 'changed'))).toBeNull();
  expect(JSON.stringify(changed)).not.toContain('n3');
  const after = result.events.reduce((s, e) => ROOM.reduce(s, e), state);
  expect(current(after).setupReady).toEqual(['white']);
  expect(gameSessionAwaitingSetup(current(after))).toBe(true);
  expect(ownGameSessionSetup(after, current(after), 'alice')).toBe('n3');
});

test('a setup must be complete and cannot change once chosen or before the game starts', () => {
  const lobby = twoPeople();
  expect(
    reason(
      handle(
        ROOM,
        lobby,
        'alice',
        command(lobby, { operation: 'setup', setup: 'n3' })
      )
    )
  ).toBe('not started');

  const state = placing();
  const sendSetup = (setup: string, s = state) =>
    reason(handle(ROOM, s, 'alice', command(s, { operation: 'setup', setup })));
  expect(sendSetup('n0')).toBe('the setup is not complete');
  const chosen = decide(state, 'alice', { operation: 'setup', setup: 'n3' });
  expect(sendSetup('n4', chosen)).toBe('your setup is already chosen');
  expect(sendSetup('n3', chosen)).toBe('your setup is already chosen');
  expect(ownGameSessionSetup(chosen, current(chosen), 'alice')).toBe('n3');
});

// regression: game-session-private-setup-ready-again-refused
test('becoming ready again in the lobby changes nothing and is not refused', () => {
  const readied = decide(twoPeople(), 'alice', { operation: 'ready' });
  const again = handle(
    ROOM,
    readied,
    'alice',
    command(readied, { operation: 'ready' })
  );
  if (!again.ok) throw new Error('refused');
  const after = again.events.reduce((s, e) => ROOM.reduce(s, e), readied);
  expect(current(after).ready).toEqual(['white']);
});

test('a game without private setups refuses a setup', () => {
  let state = decide(space('counting-race'), 'alice', {
    operation: 'create',
    mode: 'vs-human',
  });
  state = decide(state, 'bob', { operation: 'claim', side: 'black' });
  state = decide(state, 'alice', { operation: 'ready' });
  state = decide(state, 'bob', { operation: 'ready' });
  state = decide(state, 'alice', { operation: 'start' });
  const result = handle(
    ROOM,
    state,
    'alice',
    command(state, { operation: 'setup', setup: 'n3' })
  );
  expect(reason(result)).toBe('the game has no setup');
});

test("a device predicts nothing of a move's outcome; the room resolves it with both setups", () => {
  const state = underWay();
  const move = command(state, { operation: 'move', uci: 'g7', ply: 0 });
  expect(handle(DEVICE, state, 'alice', move)).toMatchObject({
    ok: true,
    events: [],
  });
  const decided = handle(ROOM, state, 'alice', move);
  if (!decided.ok) throw new Error('refused');
  const after = decided.events.reduce((s, e) => ROOM.reduce(s, e), state);
  expect(current(after).moves).toEqual([{ uci: 'g7:found', san: '7 found' }]);
  expect(current(after).outcome).toBe('white wins by found');
});

test('a device refuses a move the public position already rules out', () => {
  const state = underWay();
  const repeated = command(state, { operation: 'move', uci: 'g10', ply: 0 });
  expect(reason(handle(DEVICE, state, 'alice', repeated))).toBe(
    'move is illegal'
  );
  const forged = command(state, { operation: 'move', uci: 'g7:found', ply: 0 });
  expect(reason(handle(ROOM, state, 'alice', forged))).toBe('move is illegal');
});

test("the room draws a bot's setup as the game starts, read by nobody; a device draws none", () => {
  let state = decide(space('secret-pick'), 'alice', {
    operation: 'create',
    mode: 'vs-bot',
  });
  state = decide(state, 'alice', { operation: 'ready' });
  const start = command(state, { operation: 'start' });
  const predicted = handle(DEVICE, state, 'alice', start);
  if (!predicted.ok) throw new Error('refused');
  expect(predicted.events.some((e) => GameSessionSetupChosen.is(e))).toBe(
    false
  );
  const decided = handle(ROOM, state, 'alice', start);
  if (!decided.ok) throw new Error('refused');
  const bot = decided.events.find((e) => GameSessionSetupChosen.is(e));
  expect(bot === undefined ? null : ROOM.audience?.(bot)).toEqual([]);
  const afterStart = decided.events.reduce((s, e) => ROOM.reduce(s, e), state);
  expect(current(afterStart).status).toBe('active');
  expect(current(afterStart).setupReady).toEqual(['black']);
  expect(gameSessionAwaitingSetup(current(afterStart))).toBe(true);
  const afterAlice = decide(afterStart, 'alice', {
    operation: 'setup',
    setup: 'n3',
  });
  expect(current(afterAlice).setupReady).toEqual(['white', 'black']);
  expect(gameSessionAwaitingSetup(current(afterAlice))).toBe(false);
  expect(
    GameSessionSetupsAttr.from(afterAlice)[current(afterAlice).id]
  ).toEqual({
    white: 'n3',
    black: 'n5',
  });
});

test('a bot waits until the person confirms their setup before making its first move', () => {
  let state = decide(space('secret-pick'), 'alice', {
    operation: 'create',
    mode: 'vs-bot',
  });
  state = decide(state, 'alice', { operation: 'swap' });
  state = decide(state, 'alice', { operation: 'ready' });
  state = decide(state, 'alice', { operation: 'start' }, 1000);
  expect(current(state).setupReady).toEqual(['white']);
  const waitingGame = current(state);
  const earlyWake = handleAt(
    state,
    ROOM_SCHEDULER_IDENTITY,
    PlayGameSessionBot({ gameId: waitingGame.id, ply: 0, side: 'white' }),
    2000
  );
  if (!earlyWake.ok) throw new Error('refused');
  const stillWaiting = earlyWake.events.reduce(
    (s, e) => ROOM.reduce(s, e),
    state
  );
  expect(current(stillWaiting).moves).toEqual([]);

  state = decide(state, 'alice', { operation: 'setup', setup: 'n5' }, 5000);
  expect(current(state).setupReady).toEqual(['white', 'black']);
  expect(current(state).turnStartedAt).toBe(5000);
  const game = current(state);
  const wake = handleAt(
    state,
    ROOM_SCHEDULER_IDENTITY,
    PlayGameSessionBot({ gameId: game.id, ply: 0, side: 'white' }),
    6000
  );
  if (!wake.ok) throw new Error('refused');
  const after = wake.events.reduce((s, e) => ROOM.reduce(s, e), state);
  expect(current(after).moves).toEqual([{ uci: 'g5:found', san: '5 found' }]);
});

test('clocks do not elapse while players are choosing setups', () => {
  let state = decide(twoPeople(), 'alice', {
    operation: 'clock',
    minutes: 5,
    increment: 0,
  });
  state = decide(state, 'alice', { operation: 'ready' }, 1000);
  state = decide(state, 'bob', { operation: 'ready' }, 1000);
  state = decide(state, 'alice', { operation: 'start' }, 1000);
  state = decide(state, 'alice', { operation: 'setup', setup: 'n3' }, 120_000);
  state = decide(state, 'bob', { operation: 'setup', setup: 'n7' }, 400_000);
  const game = current(state);
  expect(game.status).toBe('active');
  expect(game.turnStartedAt).toBe(400_000);
  expect(game.remaining.white).toBe(300_000);
  expect(game.remaining.black).toBe(300_000);
});

test('a game session with private setups is never played on the device alone', () => {
  const rules = createTurnGames([secretPick.turnGame, race.turnGame]);
  const state = decide(space('secret-pick'), 'alice', {
    operation: 'create',
    mode: 'vs-bot',
  });
  expect(soloGameSession(current(state), rules)).toBe(false);
  const open = decide(space('counting-race'), 'alice', {
    operation: 'create',
    mode: 'vs-bot',
  });
  expect(soloGameSession(current(open), rules)).toBe(true);
});

test("a rematch starts with no setup of the finished game's and enters placement again on start", () => {
  const finished = (() => {
    const state = underWay();
    return decide(state, 'alice', { operation: 'move', uci: 'g7', ply: 0 });
  })();
  const rematch = decide(finished, 'alice', { operation: 'rematch' });
  const next = current(rematch);
  expect(next.id).not.toBe(current(finished).id);
  expect(next.setupReady).toBeUndefined();
  expect(ownGameSessionSetup(rematch, next, 'alice')).toBeNull();
  expect(ownGameSessionSetup(rematch, next, 'bob')).toBeNull();
  let started = decide(rematch, 'alice', { operation: 'ready' });
  started = decide(started, 'bob', { operation: 'ready' });
  started = decide(started, 'alice', { operation: 'start' });
  expect(current(started).status).toBe('active');
  expect(current(started).setupReady).toEqual([]);
  expect(gameSessionAwaitingSetup(current(started))).toBe(true);
});
