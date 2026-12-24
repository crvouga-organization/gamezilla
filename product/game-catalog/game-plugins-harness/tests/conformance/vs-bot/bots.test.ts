import { test } from 'bun:test';
import { gameBotLaws } from '@product/game-session-harness/game-bot-laws';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(import.meta.path, (game) => {
  for (const law of gameBotLaws(game)) test(law.name, law.check);
});
