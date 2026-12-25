import { test } from 'bun:test';
import { gamePuzzleContentLaws } from '@product/game-session-harness/game-puzzle-content-laws';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { CONFORMANCE_GAMES } from '../../conformance-world';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(import.meta.path, (game) => {
  for (const law of gamePuzzleContentLaws(
    game,
    CONFORMANCE_GAMES.filter(isTurnHarnessGame)
  ))
    test(law.name, law.check);
});
