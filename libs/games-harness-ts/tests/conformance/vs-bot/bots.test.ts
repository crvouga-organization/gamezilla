import { test } from 'bun:test';
import { gameBotLaws } from '@libs/game-session-harness-ts/game-bot-laws';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(import.meta.path, (game) => {
  // A whole-game playout takes close to a minute on a loaded runner, so the
  // package's timeout applies.
  for (const law of gameBotLaws(game)) test(law.name, law.check);
});
