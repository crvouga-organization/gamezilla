import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';

export const TURN_GAMES = createTurnGames(
  PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
);
