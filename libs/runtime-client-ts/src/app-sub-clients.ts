import { ACCOUNT_PRIVACY_CLIENT } from '@libs/account-privacy-client-ts/sub-client';
import { deferredModule } from '@libs/app-root-client-ts/cold-spaces-shell';
import { yieldMacrotask } from '@libs/app-root-client-ts/turn-gap';
import {
  evaluateStagedModulesOnWall,
  preloadStagedModulesOnWall,
} from '@libs/app-root-client-ts/wall-startup';
import { BILLING_CLIENT } from '@libs/billing-client-ts/sub-client';
import { FRIENDS_CLIENT } from '@libs/friends-client-ts/sub-client';
import { createMultiplayerLinkClient } from '@libs/game-matchmaking-client-ts/multiplayer-link-client';
import { createDeferredPuzzleCatalogueClient } from '@libs/game-puzzle-client-ts/deferred-catalogue-client';
import { createPuzzleLinkClient } from '@libs/game-puzzle-client-ts/puzzle-link-client';
import { dailyGamesOf } from '@libs/game-puzzle-daily-shared-ts/daily-games';
import { NOTIFICATIONS_CLIENT } from '@libs/notifications-client-ts/sub-client';
import { OBSERVATORY_CLIENT } from '@libs/observatory-client-ts/sub-client';
import {
  ADMINISTRATION_PATH,
  PUZZLE_CATALOGUE_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import { PERMISSIONS_CLIENT } from '@libs/permissions-client-ts/sub-client';
import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import { SEARCH_CLIENT } from '@libs/search-client-ts/sub-client';
import { createDeferredSpacesClient } from '@libs/spaces-client-ts/deferred-sub-client';
import { createDeferredGameRegistry } from '@libs/spaces-client-ts/game-registry-source';
import { defineSubClient, type SubClient } from '@libs/sub-client-ts/client';
import { createSyntheticPopulationClient } from '@libs/synthetic-population-client-ts/sub-client';
import {
  DeferredLiveSessionReporter,
  prefetchLiveSessionReporter,
} from './deferred-live-reporter';
import { GAME_PLUGIN_STAGE, NAVIGATION_STAGE } from './game-chunks';

export function preloadNavigation(): void {
  preloadStagedModulesOnWall(NAVIGATION_STAGE);
}

const GAME_PLUGINS = deferredModule(() => import('./game-plugins-bundle'));

function loadBundledPlugins() {
  return GAME_PLUGINS.load().then((loaded) =>
    loaded.loadGamePluginsAcrossTurns(yieldMacrotask)
  );
}

const loadedListeners: (() => void)[] = [];

export function onAppGamePluginsLoaded(listener: () => void): () => void {
  if (GAME_PLUGINS.peek() !== undefined) listener();
  loadedListeners.push(listener);
  return () => {
    const index = loadedListeners.indexOf(listener);
    if (index >= 0) loadedListeners.splice(index, 1);
  };
}

const GAME_REGISTRY = createDeferredGameRegistry(async () => {
  await evaluateStagedModulesOnWall(GAME_PLUGIN_STAGE);
  const loaded = await loadBundledPlugins();
  for (const listener of [...loadedListeners]) listener();
  return {
    games: loaded.definitions,
    clients: loaded.clients,
  };
});

async function loadTurnGames() {
  await GAME_REGISTRY.load();
  const loaded = await loadBundledPlugins();
  return loaded.turnGames;
}

async function loadDailyGames() {
  await GAME_REGISTRY.load();
  const loaded = await loadBundledPlugins();
  return dailyGamesOf(loaded.definitions);
}

const SPACES_CLIENT = createDeferredSpacesClient({
  registry: GAME_REGISTRY,
});

const PUZZLE_CATALOGUE_CLIENT = createDeferredPuzzleCatalogueClient({
  path: PUZZLE_CATALOGUE_PATH,
  administration: ADMINISTRATION_PATH,
  loadGames: async () => {
    await GAME_REGISTRY.load();
    const loaded = await loadBundledPlugins();
    return {
      turnGames: loaded.turnGames,
      clients: loaded.clients,
    };
  },
});

const SYNTHETIC_POPULATION_CLIENT = createSyntheticPopulationClient({
  loadGames: async () => {
    await GAME_REGISTRY.load();
    const loaded = await loadBundledPlugins();
    return loaded.clients;
  },
});

export const APP_SUB_CLIENTS: readonly SubClient[] = [
  PROFILE_CLIENT,
  ACCOUNT_PRIVACY_CLIENT,
  SPACES_CLIENT,
  createPuzzleLinkClient({
    turnGames: loadTurnGames,
    dailyGames: loadDailyGames,
  }),
  createMultiplayerLinkClient(loadTurnGames),
  FRIENDS_CLIENT,
  NOTIFICATIONS_CLIENT,
  SEARCH_CLIENT,
  BILLING_CLIENT,
  PERMISSIONS_CLIENT,
  defineSubClient({
    name: 'observatory',
    routes: OBSERVATORY_CLIENT.routes,
    session: DeferredLiveSessionReporter,
    prefetch: prefetchLiveSessionReporter,
  }),
  SYNTHETIC_POPULATION_CLIENT,
  PUZZLE_CATALOGUE_CLIENT,
];
