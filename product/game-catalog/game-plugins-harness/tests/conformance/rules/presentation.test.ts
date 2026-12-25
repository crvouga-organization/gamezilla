import { test } from 'bun:test';
import {
  gameFrameLaws,
  gamePresentationLaws,
} from '@product/game-session-harness/game-capability-laws';
import { forEveryGame } from '../game-suite';

forEveryGame(import.meta.path, (game) => {
  // regression: game-session-ending-descriptions-lost
  // regression: chess-title-starts-with-small-letter
  for (const law of gamePresentationLaws(game))
    test(law.name, law.check, 60_000);
  for (const law of gameFrameLaws(game)) test(law.name, law.check, 60_000);
});
