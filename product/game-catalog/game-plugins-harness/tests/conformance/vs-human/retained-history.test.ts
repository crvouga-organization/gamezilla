import { expect, test } from 'bun:test';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { recordedLine } from '@product/game-session-harness/played-rules';
import { playGameSessionMove } from '@product/game-session-shared/game-session-play';
import { gameSessionPositionAt } from '@product/game-session-shared/game-session-position';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { present } from '../../present-value';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(import.meta.path, (game) => {
  // regression: game-session-inconsistent-retained-history
  test('a retained first move cannot be silently paired with an empty action history', () => {
    const rules = createTurnGames([game.shared.turnGame]);
    const [opening, reply] = game.fixtures.firstSideVictory;
    const afterOpening = game.shared.turnGame.rules.replay(
      recordedLine(game, [present(opening, 'opening')]),
      1
    );
    const retained = {
      ...newGameSession({
        id: 'retained-match',
        creator: 'alice',
        position: afterOpening,
        sides: gameSides(game.shared.turnGame.rules),
      }),
      status: 'active' as const,
    };
    const before = JSON.stringify(retained);
    expect(() => gameSessionPositionAt(retained, 0, rules)).toThrow(
      'action history'
    );
    expect(() =>
      playGameSessionMove(retained, present(reply, 'reply'), 1000, rules)
    ).toThrow('action history');
    expect(JSON.stringify(retained)).toBe(before);
  });

  test('a retained action the game refuses is never replayed into a position', () => {
    const rules = createTurnGames([game.shared.turnGame]);
    for (const refused of game.fixtures.refusedOpenings) {
      const retained = {
        ...newGameSession({
          id: 'retained-match',
          creator: 'alice',
          position: game.shared.turnGame.rules.initial(),
          sides: gameSides(game.shared.turnGame.rules),
        }),
        status: 'active' as const,
        turn: 'black' as const,
        moves: [{ uci: refused, san: '1' }],
      };
      const before = JSON.stringify(retained);
      expect(() => gameSessionPositionAt(retained, 1, rules)).toThrow();
      expect(() =>
        playGameSessionMove(
          retained,
          present(
            game.fixtures.firstSideVictory[0],
            'game.fixtures.firstSideVictory[0]'
          ),
          1000,
          rules
        )
      ).toThrow();
      expect(JSON.stringify(retained)).toBe(before);
    }
  });
});
