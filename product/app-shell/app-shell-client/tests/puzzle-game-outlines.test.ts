import { expect, mock, test } from 'bun:test';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import {
  APP_SUB_CLIENTS,
  onAppGamePluginsLoaded,
} from '@product/app-shell-client/app-sub-clients';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@product/game-plugins-shared/game-plugins';
import { PUZZLE_GAME_OUTLINES } from '@product/game-plugins-shared/puzzle-game-outlines';
import { puzzleLinkGamesOf } from '@product/game-puzzle-client/puzzle-link-games';

test('puzzle links and daily schedules match the shipped games before any is downloaded', () => {
  const turnGames = createTurnGames(
    PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
  );

  expect(PUZZLE_GAME_OUTLINES).toEqual(
    puzzleLinkGamesOf(turnGames, GAME_DEFINITIONS)
  );
});

test('the daily and puzzle link screens download without any game', async () => {
  const screens = APP_SUB_CLIENTS.filter(
    (client) => client.name === 'puzzle-link'
  ).flatMap((client) => client.routes);
  const gamesLoaded = mock();
  const stopListening = onAppGamePluginsLoaded(gamesLoaded);

  const downloaded = await Promise.all(
    screens.map(async ({ component }) => component.preload?.())
  );
  stopListening();

  expect(screens.map((screen) => screen.path)).toContain('/daily');
  expect(downloaded).not.toContain(undefined);
  expect(gamesLoaded).not.toHaveBeenCalled();
});
