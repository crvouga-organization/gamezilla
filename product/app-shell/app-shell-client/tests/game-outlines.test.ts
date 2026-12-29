import { expect, test } from 'bun:test';
import {
  GAME_OUTLINES,
  SPACE_GAME_OUTLINES,
} from '@product/app-shell-client/game-outlines';
import {
  PlayBotsScreen,
  PlayFriendScreen,
} from '@product/game-menu-client/shared-game-screens';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import type { GameRegistry } from '@product/spaces-client/game-registry-source';

const SHIPPED: GameRegistry['clients'] = GAME_CLIENT_DEFINITIONS;

test('a space lists the shipped games, in order, before any is downloaded', () => {
  expect([...GAME_OUTLINES]).toEqual(
    SHIPPED.map((game) => ({
      id: game.id,
      title: game.title,
      players: game.players,
      bots: game.bots,
      ...(game.family === undefined ? {} : { family: game.family }),
      ...(game.mode === undefined ? {} : { mode: { game: game.mode.game } }),
      actions: game.actions,
    }))
  );
});

test('pressing any listed game can bring its choices and play screens before the game', async () => {
  expect(
    SPACE_GAME_OUTLINES.map(({ preloadMenu, ...outline }) => ({
      outline,
      prepares: preloadMenu !== undefined,
    }))
  ).toEqual(GAME_OUTLINES.map((outline) => ({ outline, prepares: true })));
  const played = SPACE_GAME_OUTLINES.find((outline) => outline.bots);
  await played?.preloadMenu?.();
  expect(PlayBotsScreen.isLoaded?.()).toBe(true);
  expect(PlayFriendScreen.isLoaded?.()).toBe(true);
}, 30_000);
