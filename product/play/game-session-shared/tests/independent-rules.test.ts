import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { Message } from '@platform/message-shared/message';
import {
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import { assertRoomModuleName } from '@platform/room-shared/types';
import type {
  GameRules,
  TurnGameCapabilities,
} from '@platform/turn-game-shared/game-rules';
import { defineGame } from '@product/game-session-shared/game-definition';
import {
  ChangeGameSession,
  PlayGameSessionBot,
} from '@product/game-session-shared/game-session-commands';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { GamesRoomAttr } from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { ScheduledBots } from '../src/scheduled-bots';
import { bots, notice, rules } from './reference-game';

function raceRoom(capabilities: TurnGameCapabilities, gameRules = rules) {
  const definition = defineGame({
    rules: gameRules,
    capabilities,
    turnAutomation: { choose: () => null, perform: async () => {} },
  });
  const module = createSpaceModule(
    assertRoomModuleName('race-room'),
    [definition],
    { now: () => 0, random: () => 0, authority: true }
  );
  const state = {
    ...module.initial(),
    ...GamesRoomAttr.selected(gameRules.id),
    ...SpaceMembersRoomAttr.hostMemberId('alice'),
    ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-10-15' } }),
  };
  return { module, state };
}

function raceDriver(room: ReturnType<typeof raceRoom>) {
  let state = room.state;
  let sequence = 0;
  const change = (input: Record<string, unknown>, accepted = true) => {
    const game = GameSessionsAttr.from(state).current;
    const result = room.module.decide(
      state,
      {
        id: `choice-${sequence++}`,
        ts: 0,
        payload: ChangeGameSession({
          gameId: game?.id ?? null,
          revision: game?.revision ?? 0,
          ...input,
        }),
      },
      'alice'
    );
    expect(result.ok).toBe(accepted);
    if (result.ok)
      for (const event of result.events)
        state = room.module.reduce(state, event);
  };
  const current = () =>
    present(
      GameSessionsAttr.from(state).current,
      'GameSessionsAttr.from(state).current'
    );
  const botMove = (payload: Message, ts: number) => {
    const result = room.module.decide(
      state,
      { id: `bot-${sequence++}`, ts, payload },
      ROOM_SCHEDULER_IDENTITY
    );
    expect(result.ok).toBe(true);
    if (result.ok)
      for (const event of result.events)
        state = room.module.reduce(state, event);
  };
  const playBotGameToFinish = () => {
    for (let ply = 0; ply < 4; ply++) {
      const game = current();
      if (game.turn === 'white') {
        change({ operation: 'move', uci: 'advance-token', ply });
        continue;
      }
      botMove(
        PlayGameSessionBot({ gameId: game.id, side: game.turn, ply }),
        ply * 1000
      );
    }
  };
  return {
    change,
    current,
    botMove,
    playBotGameToFinish,
    snapshot: () => state,
  };
}

test('a game that declares no game sessions cannot create one', () => {
  const { module, state } = raceRoom({
    matchmaking: {
      clockChoices: true as const,
      namespace: 'counting-race/',
      notice,
    },
    history: { record: String },
  });
  const result = module.decide(
    state,
    {
      id: 'choice-0',
      ts: 0,
      payload: ChangeGameSession({
        gameId: null,
        revision: 0,
        operation: 'create',
      }),
    },
    'alice'
  );
  expect(result.ok).toBe(false);
  expect(GameSessionsAttr.from(state).current).toBeNull();
});

test('a delayed undo cannot remove a later bot turn or reuse its scheduled reply after replay', () => {
  const room = raceRoom(
    { 'vs-human': { localPlayers: true }, 'vs-bot': { bots } },
    {
      ...rules,
      play(...args) {
        const step = rules.play(...args);
        return step && { ...step, winner: null, reason: null };
      },
    }
  );
  const driver = raceDriver(room);
  const advance = (ply: number) => {
    driver.change({ operation: 'move', uci: 'advance-token', ply });
    const effects = room.module.recoverLocalEffects(driver.snapshot());
    return present(effects.find(ScheduleEffect.is), 'bot reply').payload;
  };
  const prepare = (wake: ReturnType<typeof advance>) =>
    room.module.prepareLocalCommand(driver.snapshot(), wake.payload, wake.at);
  driver.change({ operation: 'create', mode: 'vs-bot' });
  driver.change({ operation: 'ready' });
  driver.change({ operation: 'start' });
  const first = advance(0);
  driver.botMove(prepare(first), first.at);
  const undo = { operation: 'takeback', revision: driver.current().revision };
  const second = advance(2);
  driver.botMove(prepare(second), second.at);
  driver.change(undo, false);
  expect(driver.current().fen).toBe('race:4');
  driver.change({ operation: 'takeback' });
  expect(driver.current().fen).toBe('race:2');
  const replay = advance(2);
  expect(prepare(second)).toEqual(second.payload);
  driver.botMove(second.payload, replay.at);
  expect(driver.current().fen).toBe('race:3');
  const fresh = prepare(replay);
  expect(fresh.payload).toMatchObject({ move: 'advance-token' });
  driver.botMove(fresh, replay.at);
  expect(driver.current().fen).toBe('race:4');
});

test('a registration accepts only the opponent type it offers', () => {
  for (const offered of ['vs-human', 'vs-bot'] as const) {
    const { module, state } = raceRoom(
      offered === 'vs-human' ? { 'vs-human': {} } : { 'vs-bot': { bots } }
    );
    for (const mode of ['vs-human', 'vs-bot'] as const) {
      const result = module.decide(
        state,
        {
          id: mode,
          ts: 0,
          payload: ChangeGameSession({
            operation: 'create',
            mode,
            gameId: null,
            revision: 0,
          }),
        },
        'alice'
      );
      expect(result.ok).toBe(mode === offered);
    }
  }
});

// regression: game-session-action-length-coupling
test('an unrelated game uses the same configuration, bot turns, completion and replay contracts against its creator', () => {
  const driver = raceDriver(raceRoom({ 'vs-human': {}, 'vs-bot': { bots } }));
  driver.change({ operation: 'create', mode: 'vs-bot' });
  // regression: game-session-cosmetic-difficulty
  const beforeDifficulty = GameSessionsAttr.from(driver.snapshot()).current;
  driver.change(
    { operation: 'difficulty', side: 'black', difficulty: 'hard' },
    false
  );
  expect(GameSessionsAttr.from(driver.snapshot()).current).toEqual(
    beforeDifficulty
  );
  driver.change({ operation: 'ready' });
  driver.change({ operation: 'start' });
  driver.playBotGameToFinish();
  const game = driver.current();
  expect(game.fen).toBe('race:4');
  expect(game.status).toBe('completed');
  expect(game.outcome).toBe('black wins by finish line');
  expect(game.moves.map((move) => move.uci)).toEqual(
    Array(4).fill('advance-token')
  );
  driver.change({ operation: 'rematch' });
  expect(GameSessionsAttr.from(driver.snapshot()).current?.fen).toBe('race:0');
  expect(GameSessionsAttr.from(driver.snapshot()).history).toEqual([game]);
});

test('a game session credits the side the rules name as winner, not the mover', () => {
  // regression: game-session-mover-credited-win
  const misere: GameRules = {
    ...rules,
    play(position, action, history, actions) {
      const played = rules.play(position, action, history, actions);
      return played?.winner === 'black'
        ? { ...played, winner: 'white', reason: 'black counted to four' }
        : played;
    },
  };
  const driver = raceDriver(
    raceRoom({ 'vs-human': {}, 'vs-bot': { bots } }, misere)
  );
  driver.change({ operation: 'create', mode: 'vs-bot' });
  driver.change({ operation: 'ready' });
  driver.change({ operation: 'start' });
  driver.playBotGameToFinish();
  const game = driver.current();
  expect(game.status).toBe('completed');
  expect(game.outcome).toBe('white wins by black counted to four');
});

test('a finished game enters the history once, however often a new game is asked for', () => {
  const room = raceRoom({ 'vs-human': {}, 'vs-bot': { bots } });
  const module = room.module;
  let state = room.state;
  const send = (id: string, input: Record<string, unknown>, ts = 0) => {
    const game = GameSessionsAttr.from(state).current;
    const result = module.decide(
      state,
      {
        id,
        ts,
        payload: ChangeGameSession({
          gameId: game?.id ?? null,
          revision: game?.revision ?? 0,
          ...input,
        }),
      },
      'alice'
    );
    if (result.ok)
      for (const event of result.events) state = module.reduce(state, event);
    return result.ok;
  };
  expect(send('create-1', { operation: 'create', mode: 'vs-human' })).toBe(
    true
  );
  expect(send('cancel-1', { operation: 'cancel' })).toBe(true);
  const first = present(
    GameSessionsAttr.from(state).current,
    'GameSessionsAttr.from(state).current'
  );
  expect(first.status).toBe('cancelled');

  expect(send('rematch-1', { operation: 'rematch' })).toBe(true);
  expect(send('rematch-1', { operation: 'rematch' })).toBe(false);
  expect(send('create-2', { operation: 'create', mode: 'vs-human' })).toBe(
    false
  );
  expect(GameSessionsAttr.from(state).history.map((g) => g.id)).toEqual([
    first.id,
  ]);

  expect(send('cancel-2', { operation: 'cancel' })).toBe(true);
  const second = present(
    GameSessionsAttr.from(state).current,
    'GameSessionsAttr.from(state).current'
  );
  expect(send('create-3', { operation: 'create', mode: 'vs-human' })).toBe(
    true
  );
  const history = GameSessionsAttr.from(state).history.map((g) => g.id);
  expect(history).toEqual([first.id, second.id]);
  expect(new Set(history).size).toBe(history.length);
});

test('the scheduled bot receives the same position, draw, side and firing time as local preparation', async () => {
  let searches = 0;
  const search = new ScheduledBots(
    bots,
    ({ position, strength, hand, random }, done) => {
      searches++;
      expect(position).toBe('race:1');
      expect(hand).toBeNull();
      expect(random()).toBe(0);
      void Promise.resolve().then(() =>
        done(bots.choose(position, strength, random, hand))
      );
      return () => {};
    }
  );
  const room = raceRoom({ 'vs-bot': { bots: search } });
  const driver = raceDriver(room);
  driver.change({ operation: 'create', mode: 'vs-bot' });
  driver.change({ operation: 'ready' });
  driver.change({ operation: 'start' });
  driver.change({ operation: 'move', uci: 'advance-token', ply: 0 });
  const state = driver.snapshot();
  const { payload } = present(
    room.module.recoverLocalEffects(state).find(ScheduleEffect.is),
    'bot wake'
  ).payload;
  const at = 1931;
  const prepared = await new Promise<Message | null>((resolve) => {
    expect(
      room.module.startScheduledCommand?.(state, payload, at, resolve)
    ).toBeFunction();
  });
  expect(prepared).toEqual(room.module.prepareLocalCommand(state, payload, at));
  expect(prepared?.payload).toMatchObject({
    at,
    side: 'black',
    ply: 1,
    move: 'advance-token',
  });
  driver.botMove(present(prepared, 'prepared move'), at);
  expect(
    room.module.startScheduledCommand?.(
      driver.snapshot(),
      payload,
      at,
      () => {}
    )
  ).toBeNull();
  expect(searches).toBe(1);
});
