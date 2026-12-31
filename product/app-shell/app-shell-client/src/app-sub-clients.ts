import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  type ReleasedAnswers,
  releasedAnswersOnceLoaded,
} from '@platform/sync-engine-results-shared/released-answers';
import { ACCOUNT_PRIVACY_CLIENT } from '@product/account-privacy-client/sub-client';
import {
  defineSubClient,
  type SubClient,
} from '@product/app-module-client/client';
import { deferredModule } from '@product/app-root-client/cold-spaces-shell';
import { yieldMacrotask } from '@product/app-root-client/turn-gap';
import { evaluateStagedModulesOnWall } from '@product/app-root-client/wall-startup';
import { warmStagedModulesOnWall } from '@product/app-root-client/warm-staged-modules';
import { warmGamesWith } from '@product/app-shell-shared/game-warmup';
import { BILLING_CLIENT } from '@product/billing-client/sub-client';
import { FRIENDS_CLIENT } from '@product/friends-client/sub-client';
import { createMultiplayerLinkClient } from '@product/game-matchmaking-client/multiplayer-link-client';
import { createDeferredPuzzleCatalogueClient } from '@product/game-puzzle-client/deferred-catalogue-client';
import { createPuzzleLinkClient } from '@product/game-puzzle-client/puzzle-link-client';
import { NOTIFICATIONS_CLIENT } from '@product/notifications-client/sub-client';
import { OBSERVATORY_CLIENT } from '@product/observatory-client/sub-client';
import {
  ADMINISTRATION_PATH,
  PUZZLE_CATALOGUE_PATH,
} from '@product/observatory-shared/observatory-routes';
import { PERMISSIONS_CLIENT } from '@product/permissions-client/sub-client';
import { PROFILE_CLIENT } from '@product/profile-client/sub-client';
import {
  PLAY_GAME_ROUTE,
  PLAY_PATH,
} from '@product/quick-play-client/quick-play-kind';
import { createSearchClient } from '@product/search-client/create-sub-client';
import { createDeferredSpacesClient } from '@product/spaces-client/deferred-sub-client';
import { createDeferredGameRegistry } from '@product/spaces-client/game-registry-source';
import {
  DeferredLiveSessionReporter,
  prefetchLiveSessionReporter,
} from './deferred-live-reporter';
import { SPACE_GAME_OUTLINES } from './game-outlines';
import { QuickPlayGames } from './quick-play-games';
import type { ReleaseSite } from './released-answer-sources';
import {
  GAME_PLUGIN_STAGE,
  GAME_RULES_STAGE,
  NAVIGATION_STAGE,
  NEW_SPACE_STAGE,
} from './start-stages';

export function preloadNavigation(): void {
  void warmStagedModulesOnWall(NAVIGATION_STAGE)
    .then(() => warmStagedModulesOnWall(NEW_SPACE_STAGE))
    .then(() => warmStagedModulesOnWall(GAME_RULES_STAGE));
}

const GAME_PLUGINS = deferredModule(() => import('./game-plugins-bundle'));

function loadBundledPlugins() {
  return GAME_PLUGINS.load().then((loaded) =>
    loaded.loadGamePluginsAcrossTurns(yieldMacrotask)
  );
}

warmGamesWith(async () => {
  if (GAME_PLUGINS.peek() === undefined)
    await evaluateStagedModulesOnWall(GAME_RULES_STAGE);
});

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

const PUZZLE_OUTLINES = deferredModule(
  () => import('@product/game-plugins-shared/puzzle-game-outlines')
);

const SPACES_CLIENT = createDeferredSpacesClient({
  registry: GAME_REGISTRY,
  outlines: SPACE_GAME_OUTLINES,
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

const SearchWithGames = deferredComponent(() => import('./search-with-games'));

const PlayLinkScreen = deferredComponent(
  () => import('./play-link-screen'),
  'PlayLinkScreen'
);

export const APP_SUB_CLIENTS: readonly SubClient[] = [
  PROFILE_CLIENT,
  ACCOUNT_PRIVACY_CLIENT,
  defineSubClient({
    name: 'quick-play',
    routes: [
      { path: PLAY_PATH, component: PlayLinkScreen },
      { path: PLAY_GAME_ROUTE, component: PlayLinkScreen },
    ],
    chrome: QuickPlayGames,
  }),
  SPACES_CLIENT,
  createPuzzleLinkClient(() =>
    PUZZLE_OUTLINES.load().then((loaded) => loaded.PUZZLE_GAME_OUTLINES)
  ),
  createMultiplayerLinkClient(loadTurnGames),
  FRIENDS_CLIENT,
  NOTIFICATIONS_CLIENT,
  createSearchClient(SearchWithGames),
  BILLING_CLIENT,
  PERMISSIONS_CLIENT,
  defineSubClient({
    name: 'observatory',
    routes: OBSERVATORY_CLIENT.routes,
    session: DeferredLiveSessionReporter,
    prefetch: prefetchLiveSessionReporter,
  }),
  PUZZLE_CATALOGUE_CLIENT,
];

const RELEASED_ANSWER_SOURCES = deferredModule(
  () => import('./released-answer-sources')
);

const RELEASED_QUERY_NAMES: ReadonlySet<string> = new Set([
  'chessPuzzleNearest',
  'chessPuzzlePool',
  'clientConfig',
  'puzzleContentEditions',
  'puzzleContentPackItems',
  'puzzleContentPlatformPacks',
  'puzzleContentPublished',
]);

export function appReleasedAnswers(site: ReleaseSite): ReleasedAnswers {
  return releasedAnswersOnceLoaded(RELEASED_QUERY_NAMES, async () =>
    (await RELEASED_ANSWER_SOURCES.load()).releasedAnswerSources(
      site,
      RELEASED_QUERY_NAMES
    )
  );
}
