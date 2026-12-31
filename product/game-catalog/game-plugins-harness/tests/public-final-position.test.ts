import { expect, test } from 'bun:test';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { publicBoard } from '@product/game-puzzle-client/result-board';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';

for (const game of HARNESS_GAMES.filter(isTurnHarnessGame))
  test(`${game.label} says whether its positions can be shared as a link`, () => {
    const position = game.shared.registration.rules.initial();
    expect(publicBoard(position) !== null).toBe(
      game.fixtures.publicFinalPosition === true
    );
  });
