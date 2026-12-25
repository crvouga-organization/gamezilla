import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import {
  assertRoomModuleName,
  ROOM_ERROR_TYPE,
} from '@platform/room-shared/types';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { BLUE_FLEET } from '@product/battleship-harness/battleship-fixtures';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import {
  ChangeGameSession,
  ChangeLocalGameSession,
  type GameSessionBotWake,
  PlayGameSessionBot,
} from '@product/game-session-shared/game-session-commands';
import { localGameSessionEffects } from '@product/game-session-shared/game-session-effects';
import {
  type GameSession,
  type GameSessionParticipant,
  GameSessionsAttr,
} from '@product/game-session-shared/game-session-state';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { present } from './present-value';

const games = HARNESS_GAMES.map((item) => item.shared);
const rules = createTurnGames(games.map((game) => game.registration));
const room = createSpaceModule(assertRoomModuleName('bot-takeback'), games, {
  now: () => 0,
  random: () => 0,
  authority: true,
});

function scheduled(game: GameSession) {
  for (const effect of localGameSessionEffects(game, rules)) {
    if (!ScheduleEffect.is(effect)) continue;
    const wake = effect.payload.payload;
    if (PlayGameSessionBot.is(wake)) return wake.payload;
  }
  throw new Error('Missing scheduled bot reply');
}

function commands() {
  let state = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats({
      alice: { joinedAt: '2026-01-01' },
      bob: { joinedAt: '2026-01-01' },
    }),
  };
  let ts = 0;
  const current = () => present(GameSessionsAttr.from(state).current, 'table');
  function decide(payload: Message, actor = 'alice') {
    ts += 1000;
    return room.decide(state, { id: 'step-' + ts, ts, payload }, actor);
  }
  function send(payload: Message) {
    const result = decide(payload);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    state = result.events.reduce(room.reduce, state);
    return current();
  }
  function choice(input: GameSessionInput) {
    const game = GameSessionsAttr.from(state).current;
    return {
      ...input,
      gameId: game?.id ?? null,
      revision: game?.revision ?? 0,
    };
  }
  const play = (input: GameSessionInput) =>
    send(ChangeGameSession(choice(input)));
  const move = (uci: string) =>
    play({ operation: 'move', uci, ply: current().moves.length });
  const bot = (move: string, wake: GameSessionBotWake = scheduled(current())) =>
    send(PlayGameSessionBot({ ...wake, at: ts + 1000, move }));
  function refuse(actor = 'alice', revision = current().revision) {
    const payload = ChangeGameSession({
      ...choice({ operation: 'takeback' }),
      revision,
    });
    expect(decide(payload, actor)).toMatchObject({
      ok: false,
      error: { type: ROOM_ERROR_TYPE.conflict },
    });
  }
  function changeSeat(black: GameSessionParticipant) {
    const games = GameSessionsAttr.from(state);
    state = {
      ...state,
      ...GameSessionsAttr({ ...games, current: { ...current(), black } }),
    };
  }
  const undo = () =>
    send(
      ChangeLocalGameSession({
        choice: choice({ operation: 'takeback' }),
        at: ts + 1000,
      })
    );
  return { play, move, bot, current, undo, refuse, changeSeat };
}

function start(game: string, settings: GameSessionInput[] = []) {
  const table = commands();
  table.play({ operation: 'create', game, mode: 'vs-bot' });
  for (const setting of settings) table.play(setting);
  table.play({ operation: 'ready' });
  expect(table.play({ operation: 'start' }).status).toBe('active');
  if (game === 'battleship')
    table.play({ operation: 'setup', setup: BLUE_FLEET });
  return table;
}

function expectRestored(before: GameSession, table: ReturnType<typeof start>) {
  const after = table.current();
  expect(after.turn).toBe(before.turn);
  expect(after[after.turn].person).toBe('alice');
  expect(after.moves.length).toBeGreaterThan(before.moves.length);
  const restored = table.undo();
  expect(restored.moves).toEqual(before.moves);
  expect(restored).toMatchObject({
    id: before.id,
    status: 'active',
    turn: before.turn,
    fen: before.fen,
    revision: after.revision + 1,
  });
}

test.each([
  { game: 'chess', move: 'e2e4', replies: ['e7e5'], alternative: 'd2d4' },
  { game: 'connect-four', move: '0', replies: ['1'], alternative: '3' },
  { game: 'quoridor', move: 'e2', replies: ['d4v'], alternative: 'd4h' },
  {
    game: 'quoridor-hill',
    move: 'e2',
    replies: ['a4', 'e8', 'i4'],
    alternative: 'd1',
  },
])(
  '$game rewinds a whole bot cycle and accepts a different human move',
  ({ game, move, replies, alternative }) => {
    const table = start(game);
    const before = table.current();
    table.refuse();
    table.move(move);
    for (const reply of replies) {
      table.refuse();
      table.bot(reply);
    }
    table.refuse('bob');
    expectRestored(before, table);
    table.refuse();
    expect(table.move(alternative).moves.map((m) => m.uci)).toEqual([
      alternative,
    ]);
  }
);

test('playing Black keeps the opening bot move and allows successive rewinds', () => {
  const table = start('chess', [{ operation: 'swap' }]);
  const first = table.bot('e2e4');
  table.refuse();
  table.move('e7e5');
  const second = table.bot('g1f3');
  table.move('b8c6');
  table.bot('f1c4');
  expectRestored(second, table);
  expectRestored(first, table);
  table.refuse();
});

test('Pop Out restores the configured board and the removed disc', () => {
  const table = start('connect-four', [
    { operation: 'rules', choice: 'pop-out' },
  ]);
  const root = table.current();
  table.move('p71:0');
  const prior = table.bot('p71:1');
  table.move('p71:p0');
  table.bot('p71:3');
  expectRestored(prior, table);
  expectRestored(root, table);
});

test('the bot can reply twice at a series boundary before the next human decision', () => {
  const table = start('connect-four', [
    { operation: 'rules', choice: 'series-2' },
  ]);
  for (const action of ['0', '2', '4']) {
    table.move('c72:' + action);
    table.bot('c72:1');
  }
  const before = table.current();
  table.move('c72:6');
  expect(table.bot('c72:1').turn).toBe('black');
  table.refuse();
  table.bot('c72:3');
  expectRestored(before, table);
});

test('a human starting the next round can undo just the winning move', () => {
  const table = start('connect-four', [
    { operation: 'rules', choice: 'series-2' },
    { operation: 'swap' },
  ]);
  for (const action of ['0', '2', '4']) {
    table.bot('c72:' + action);
    table.move('c72:1');
  }
  const before = table.bot('c72:6');
  expect(table.move('c72:1').turn).toBe('black');
  expectRestored(before, table);
});

test('a delayed takeback cannot undo a later bot cycle or a replay at the same ply', () => {
  const table = start('chess');
  table.move('e2e4');
  const first = table.bot('e7e5');
  table.move('g1f3');
  const second = table.bot('b8c6');
  table.refuse('alice', first.revision);
  expectRestored(first, table);
  table.move('g1f3');
  table.bot('b8c6');
  table.refuse('alice', second.revision);
  expectRestored(first, table);
});

test('a delayed bot wake cannot play at a reused ply after one or more rewinds', () => {
  const table = start('chess');
  for (const action of ['e2e4', 'd2d4']) {
    const prior = table.move(action);
    const stale = scheduled(prior);
    table.bot('e7e5', stale);
    table.play({ operation: 'takeback' });
    const replayed = table.move(action);
    const fresh = scheduled(replayed);
    expect(fresh).toMatchObject({ revision: replayed.revision });
    expect(table.bot('e7e5', stale)).toEqual(replayed);
    expect(table.bot('c7c5', fresh).moves.map((m) => m.uci)).toEqual([
      action,
      'c7c5',
    ]);
    table.refuse('alice', prior.revision);
    table.undo();
  }
});

test('timed Chess refuses a takeback even after the bot replies', () => {
  const table = start('chess', [
    { operation: 'clock', minutes: 3, increment: 2 },
  ]);
  table.move('e2e4');
  expect(table.bot('e7e5').turn).toBe('white');
  table.refuse();
});

test.each([
  { game: 'word-tiles', move: 'pass', reply: 'pass' },
  { game: 'battleship', move: 'f2', reply: 'a2' },
])(
  '$game cannot rewind revealed private information',
  ({ game, move, reply }) => {
    const table = start(game);
    table.move(move);
    expect(table.bot(reply)).toMatchObject({ turn: 'white', status: 'active' });
    table.refuse();
  }
);

test('a restored Hill table with a second human or a local seat is not solo', () => {
  const table = start('quoridor-hill');
  table.move('e2');
  for (const reply of ['a4', 'e8', 'i4']) table.bot(reply);
  table.changeSeat({ kind: 'person', person: 'bob' });
  table.refuse();
  table.changeSeat({ kind: 'local', person: '' });
  table.refuse();
});
