import { startSessionRealm } from '@apps/synthetic-population-worker/session-realm';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { gameSides } from '@platform/turn-game-shared/game-rules';

const game = PLAYABLE_GAME_DEFINITIONS.find(
  (candidate) =>
    candidate.turnGame?.capabilities.matchmaking !== undefined &&
    gameSides(candidate.turnGame.rules).length === 2
);
if (game?.automation === undefined)
  throw new Error('No two-person matching turn game is registered');
startSessionRealm([game.automation]);
