import { expect, test } from 'bun:test';
import {
  playGameSessionChoice,
  playGameSessionMove,
} from '@libs/game-session-shared-ts/game-session-play';
import {
  type GameSession,
  LOCAL_GAME_SESSION_SIDE,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  canTakeBack,
  takeBack,
} from '@libs/game-session-shared-ts/game-session-takeback';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  createTurnGames,
  GAME_SIDES,
  type GameRules,
  gameSides,
  type TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { handDrawRules } from './hand-draw';
import { continuousRaceGame } from './reference-continuous-game';
import { rules } from './reference-game';
import { hybridRaceGame } from './reference-hybrid-race';
import { secretPickRules } from './secret-pick';

const creator = 'alice';
const capabilities = { 'vs-human': { localPlayers: true } } as const;
const games = createTurnGames([{ rules, capabilities }]);

function start(table = games, position = rules.initial()) {
  const game = newGameSession({
    id: 'local',
    creator,
    position,
    sides: gameSides(table.forPosition(position)),
  });
  for (const side of game.sides.slice(1)) game[side] = LOCAL_GAME_SESSION_SIDE;
  game.ready = ['white'];
  return present(
    playGameSessionChoice(
      game,
      { operation: 'start', gameId: game.id, revision: game.revision },
      { actor: creator, now: 10 },
      table
    ),
    'shared game'
  );
}

function move(game: GameSession, table = games, action = 'advance-token') {
  return present(
    playGameSessionMove(game, action, 20 + game.moves.length, table),
    action
  );
}

function refused(game: GameSession, table: TurnGames = games, actor = creator) {
  expect(canTakeBack(game, actor, table)).toBe(false);
  expect(takeBack(game, actor, 50, table)).toBeNull();
}

test('a local player can rewind either side, clear pending draws and continue from the shortened record', () => {
  const first = move(start());
  const second = {
    ...move(first),
    revision: 7,
    drawOfferedBy: creator,
    drawAcceptedBy: [creator],
    declinedOffers: [creator],
  };
  expect(canTakeBack(second, creator, games)).toBe(true);
  const prior = present(takeBack(second, creator, 50.9, games), 'first move');
  expect(prior).toEqual({
    ...first,
    rewound: true,
    revision: 8,
    turnStartedAt: 50,
  });
  expect(second.moves).toHaveLength(2);
  expect(second.drawOfferedBy).toBe(creator);
  expect(move(prior).fen).toBe(second.fen);
  const initial = present(takeBack(prior, creator, 60, games), 'initial');
  expect(initial).toEqual({
    ...start(),
    rewound: true,
    revision: 9,
    turnStartedAt: 60,
  });
  refused(initial);
});

test('four local seats rewind to the actual mover even after the creator changes seats', () => {
  const turns: GameRules = {
    ...rules,
    sides: GAME_SIDES,
    play(...args) {
      const result = rules.play(...args);
      return (
        result && {
          ...result,
          turn: present(GAME_SIDES[(args[3].length + 1) % 4], 'turn'),
        }
      );
    },
  };
  const table = createTurnGames([{ rules: turns, capabilities }]);
  const game = start(table);
  [game.white, game.blue] = [game.blue, game.white];
  game.ready = ['blue'];
  const third = move(move(move(game, table), table), table);
  expect(third.turn).toBe('blue');
  expect(takeBack(third, creator, 50, table)?.turn).toBe('red');
  refused({ ...third, black: { kind: 'person', person: 'bob' } }, table);
  refused({ ...third, black: { kind: 'bot', person: '' } }, table);
});

test('a series preserves its custom opening and the rules-selected turn across a round boundary', () => {
  const series: GameRules = {
    ...rules,
    turnOrder: 'rules',
    configuration: { apply: () => 'race:1', restart: () => 'race:1' },
    replay: (actions, ply) =>
      actions[0] === 'custom' ? `race:${ply + 1}` : rules.replay(actions, ply),
    play(position, action, history, actions) {
      if (action !== 'custom') return null;
      const result = rules.play(position, 'advance-token', history, actions);
      return result && { ...result, turn: 'white' };
    },
  };
  const table = createTurnGames([{ rules: series, capabilities }]);
  const root = start(table, 'race:1');
  const first = move(root, table, 'custom');
  const second = move(first, table, 'custom');
  const restored = present(takeBack(second, creator, 50, table), 'next round');
  expect(restored.turn).toBe('white');
  expect(restored.fen).toBe(first.fen);
  const opening = present(
    takeBack(restored, creator, 51, table),
    'configured opening'
  );
  expect(opening.fen).toBe(root.fen);
  expect(move(opening, table, 'custom').fen).toBe(first.fen);
});

test('only the creator at a live untimed shared table may rewind a valid nonterminal move', () => {
  const first = move(start());
  refused(first, games, 'bob');
  const changes: Partial<GameSession>[] = [
    { creator: 'bob' },
    { white: LOCAL_GAME_SESSION_SIDE },
    { mode: 'vs-bot' },
    { status: 'completed' },
    { status: 'cancelled' },
    { status: 'configuring' },
    { minutes: 1 },
    { increment: 1 },
    { tournamentId: 'cup' },
    { tournamentClock: true },
    { standIns: ['white'] },
    { hadStandIn: true },
    { awaiting: ['white'] },
    { committed: ['black'] },
    { turn: 'white' },
    { fen: 'unknown' },
    { fen: 'race:2' },
    { moves: [{ uci: 'invalid', san: 'step 1' }] },
  ];
  for (const change of changes) refused({ ...first, ...change });
  refused({ ...move(move(move(first))), status: 'active' });
  refused(
    first,
    createTurnGames([{ rules, capabilities: { 'vs-human': {} } }])
  );
});

test('private hands, private setups, live simulations and hybrid commands cannot be taken back', () => {
  for (const [definition, action] of [
    [secretPickRules, 'g1:higher'],
    [handDrawRules, 'keep'],
  ] as const) {
    const table = createTurnGames([{ rules: definition, capabilities }]);
    refused(move(start(table, definition.initial()), table, action), table);
  }
  for (const game of [continuousRaceGame, hybridRaceGame]) {
    const table = createTurnGames([{ ...game.registration, capabilities }]);
    const root = start(table, game.registration.rules.initial());
    const active = game.turnGame
      ? move(root, table)
      : { ...root, moves: move(start()).moves };
    refused(active, table);
  }
});
