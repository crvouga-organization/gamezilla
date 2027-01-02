import { expect, test } from 'bun:test';
import {
  GAME_OUTLINES,
  SPACE_GAME_OUTLINES,
} from '@product/app-shell-client/game-outlines';
import {
  PlayBotsScreen,
  PlayFriendScreen,
} from '@product/game-menu-client/shared-game-screens';
import { SPACE_MODE_OUTLINES } from '@product/game-menu-client/space-mode-outlines';
import { SPACE_MODE_REGISTRY } from '@product/game-menu-client/space-modes';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import type { GameRegistry } from '@product/spaces-client/game-registry-source';
import {
  buildSpaceModeCatalog,
  createSpaceModeRegistry,
} from '@product/spaces-shared/space-mode';

const SHIPPED: GameRegistry['clients'] = GAME_CLIENT_DEFINITIONS;

test('a space lists the shipped games, in order, with matching capabilities before any is downloaded', () => {
  expect(
    GAME_OUTLINES.map((outline) => ({
      id: outline.id,
      title: outline.title,
      players: outline.players,
      bots: outline.bots,
      family: outline.family,
      modeGame: outline.mode?.game,
      actions: outline.actions,
      capabilities: [...(outline.capabilities?.ids ?? [])].sort(),
      offlineDisabledModes: [...(outline.offlineDisabledModes ?? [])].sort(),
    }))
  ).toEqual(
    SHIPPED.map((game) => ({
      id: game.id,
      title: game.title,
      players: game.players,
      bots: game.bots,
      family: game.family,
      modeGame: game.mode?.game,
      actions: game.actions,
      capabilities: [...(game.capabilities?.ids ?? [])].sort(),
      offlineDisabledModes: [...(game.offlineDisabledModes ?? [])].sort(),
    }))
  );
});

test('mode outlines resolve the same mode list and eligible games as shipped plugins', () => {
  const outlineCatalog = buildSpaceModeCatalog(
    createSpaceModeRegistry(SPACE_MODE_OUTLINES),
    GAME_OUTLINES
  );
  const liveCatalog = buildSpaceModeCatalog(SPACE_MODE_REGISTRY, SHIPPED);
  expect(outlineCatalog.availableModes.map((mode) => mode.id)).toEqual(
    liveCatalog.availableModes.map((mode) => mode.id)
  );
  for (const mode of liveCatalog.availableModes) {
    expect(outlineCatalog.entry(mode.id)?.games.map((g) => g.id)).toEqual(
      liveCatalog.entry(mode.id)?.games.map((g) => g.id)
    );
  }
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
