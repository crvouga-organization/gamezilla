import { test } from 'bun:test';
import { gameRulesLaws } from '@product/game-session-harness/game-rules-laws';
import { CONFORMANCE_GAMES } from '../../conformance-world';
import { forEveryTurnGame } from '../game-suite';

forEveryTurnGame(import.meta.path, (game) => {
  const others = CONFORMANCE_GAMES.filter((other) => other !== game);
  for (const law of gameRulesLaws(game, others))
    test(law.name, law.check, 60_000);
});
