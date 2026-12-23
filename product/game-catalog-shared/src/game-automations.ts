import { PLAYABLE_GAME_DEFINITIONS } from '@product/games-shared/game-plugins';

export const GAME_AUTOMATIONS = PLAYABLE_GAME_DEFINITIONS.flatMap((game) =>
  game.automation === undefined ? [] : [game.automation]
);
