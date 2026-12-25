import { expect, test } from 'bun:test';
import { playMultiplayerMove } from '@libs/game-matchmaking-shared-ts/game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  MULTISEAT_GAMES,
  MULTISEAT_RULES,
  multiseatGame,
} from './multiseat-fixture';

function register(rules: GameRules) {
  return createTurnGames([
    { ...present(MULTISEAT_GAMES.games[0], 'fixture'), rules },
  ]);
}

test('matched presets must be recognized and give everyone an opening move', () => {
  expect(() =>
    register({ ...MULTISEAT_RULES, matchedInitial: () => 'invalid' })
  ).toThrow('matched opening');
  const games = register({
    ...MULTISEAT_RULES,
    turnOrder: 'rules',
    matchedInitial: MULTISEAT_RULES.initial,
    play(...args) {
      const step = MULTISEAT_RULES.play(...args);
      return step && { ...step, turn: 'white' };
    },
  });
  expect(() =>
    playMultiplayerMove(
      multiseatGame(),
      { actorId: 'alice', revision: 0, uci: 'step', nowMs: 0 },
      games
    )
  ).toThrow('first move');
  const afterOpening = multiseatGame({
    fen: 'four-seat-reference:4',
    revision: 4,
    pgn: '4',
  });
  expect(
    playMultiplayerMove(
      afterOpening,
      { actorId: 'alice', revision: 4, uci: 'step', nowMs: 0 },
      games
    ).game.turn
  ).toBe('alice');
});
