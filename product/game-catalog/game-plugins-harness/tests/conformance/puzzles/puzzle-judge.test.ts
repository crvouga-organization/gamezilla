import { test } from 'bun:test';
import { gamePuzzleJudgeLaws } from '@product/game-session-harness/game-puzzle-judge-laws';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(import.meta.path, (game) => {
  for (const law of gamePuzzleJudgeLaws(game)) test(law.name, law.check);
});
