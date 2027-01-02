import {
  createTurnGames,
  prepareTurnGames,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { ACCOUNT_PRIVACY_HARNESS_SLICE } from '@product/account-privacy-harness/account-privacy-harness-slice';
import { clientConfig } from '@product/app-config-shared/client-config-query';
import { BILLING_HARNESS_SLICE } from '@product/billing-harness/billing-harness-slice';
import { FRIENDS_HARNESS_SLICE } from '@product/friends-harness/friends-harness-slice';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { createMultiplayerLinkClient } from '@product/game-matchmaking-client/multiplayer-link-client';
import { MATCHED_GAME_HARNESS_ACTIONS } from '@product/game-matchmaking-harness/matched-game-actions';
import {
  registerKnownDeals,
  registerKnownSetups,
} from '@product/game-matchmaking-harness/multiplayer-setups';
import {
  stopScenarioSearches,
  withOpponentSearchCleanup,
} from '@product/game-matchmaking-harness/opponent-search-cleanup';
import { OPPONENT_SEEKING_ACTIONS } from '@product/game-matchmaking-harness/opponent-seeking';
import type { GameClientRegistration } from '@product/game-menu-client/game-client';
import { createPuzzleCatalogueClient } from '@product/game-puzzle-client/puzzle-catalogue-client';
import { createPuzzleLinkClient } from '@product/game-puzzle-client/puzzle-link-client';
import { puzzleLinkGamesOf } from '@product/game-puzzle-client/puzzle-link-games';
import { GAME_PUZZLE_SERVER } from '@product/game-puzzle-shared/puzzle-sub-server';
import {
  gamePuzzleSubs,
  type PuzzleGameOffering,
} from '@product/game-puzzle-shared/sub';
import { seedStarterContent } from '@product/game-puzzle-starter-shared/starter-content';
import { createGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { createGameSessionServer } from '@product/game-session-server/sub-server';
import type { PuzzleGameDefinition } from '@product/game-session-shared/game-definition';
import { NOTIFICATIONS_HARNESS_SLICE } from '@product/notifications-harness/notifications-harness-slice';
import {
  ADMINISTRATION_PATH,
  PUZZLE_CATALOGUE_PATH,
} from '@product/observatory-shared/observatory-routes';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { PROFILE_HARNESS_SLICE } from '@product/profile-harness/profile-harness-slice';
import { catalogueLoadServers } from '@product/puzzle-catalogue-server/catalogue-load-server';
import { createBuiltInAnswers } from '@product/puzzle-import-shared/built-in-answers';
import { PUZZLE_CATALOGUE_SUB } from '@product/puzzle-import-shared/catalogue-load-sub';
import {
  publicPuzzleQuestions,
  releasedPuzzleQuestions,
} from '@product/puzzle-import-shared/puzzle-questions';
import { SEARCH_HARNESS_SLICE } from '@product/search-harness/search-harness-slice';
import { spacesHarnessSlice } from '@product/spaces-harness/spaces-harness-slice';
import type { HarnessComposition } from '@product/test-world-harness/composition';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import type { OpenHarnessOptions } from '@product/test-world-harness/mode';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from '@product/test-world-harness/open-harness';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import { composeHarnessSlices } from '@product/test-world-harness/slices';
import { GAME_SESSION_HARNESS_ACTIONS } from './game-session-actions';
import { gameSessionBotRoomNode } from './game-session-bots';
import type { HarnessGame } from './harness-game';
import { assertHarnessGame, isTurnHarnessGame } from './harness-game';
import { registerHarnessGames } from './harness-game-of';
import { seedKnownPuzzles } from './known-puzzle-catalogue';

const STARTER_SEEDED_AT = Date.UTC(2026, 0, 1);

export type GameSystemOptions = {
  readonly puzzleOnly?: readonly {
    shared: PuzzleGameDefinition;
    client: GameClientRegistration;
  }[];
  readonly slices?: readonly HarnessSlice[];
  readonly knownPuzzles?: boolean;
  readonly beside?: readonly HarnessSlice[];
  readonly product?: Parameters<typeof defineProductSystem>[1];
};

function releaseOf(
  definitions: Parameters<typeof releasedPuzzleQuestions>[0] &
    Parameters<typeof publicPuzzleQuestions>[0]
): NonNullable<HarnessComposition['release']> {
  return {
    questions: [
      { name: clientConfig.name, params: {} },
      ...releasedPuzzleQuestions(definitions),
    ],
    publicQuestions: publicPuzzleQuestions(definitions),
    packs: createBuiltInAnswers(async () => undefined),
  };
}

export function gameSystem(
  name: string,
  games: readonly HarnessGame[],
  options: GameSystemOptions = {}
) {
  for (const game of games) assertHarnessGame(game);
  const turnGames = createTurnGames(
    games.map((game) => game.shared.registration)
  );
  const registry = [...games, ...(options.puzzleOnly ?? [])];
  const definitions = registry.map((game) => game.shared);
  const spaces = spacesHarnessSlice({
    games: definitions,
    clients: registry.map((game) => game.client),
    blocks: FRIENDS_BLOCK_RELATION,
  });
  if (spaces.roomNode === undefined)
    throw new Error('Games need the spaces room node');
  const world = composeHarnessSlices(name, [
    ACCOUNT_PRIVACY_HARNESS_SLICE,
    PROFILE_HARNESS_SLICE,
    { ...spaces, roomNode: gameSessionBotRoomNode(spaces.roomNode) },
    FRIENDS_HARNESS_SLICE,
    NOTIFICATIONS_HARNESS_SLICE,
    SEARCH_HARNESS_SLICE,
    ...gameSlices(games, options),
    gameSessionSlice(turnGames, games),
    ...gamePuzzleSlices(turnGames, games, options, definitions),
    catalogueSlice(turnGames, games),
    BILLING_HARNESS_SLICE,
    ...liveSessionTables(options.beside),
    ...(options.beside ?? []),
  ]);
  const composition: HarnessComposition = {
    ...world,
    release: releaseOf(definitions),
  };
  registerHarnessGames(composition, games);
  registerKnownSetups(
    composition,
    (position, side) =>
      games
        .filter(isTurnHarnessGame)
        .find((game) => game.shared.registration.rules.recognizes(position))
        ?.fixtures.setups?.[side]
  );
  registerKnownDeals(
    composition,
    (position) =>
      games
        .filter(isTurnHarnessGame)
        .find((game) => game.shared.turnGame.rules.recognizes(position))
        ?.fixtures.knownDeal?.hidden
  );
  return Object.assign(defineProductSystem(composition, options.product), {
    afterScenario: stopScenarioSearches,
  });
}

function gameSlices(
  games: readonly HarnessGame[],
  options: GameSystemOptions
): HarnessSlice[] {
  const replaced = new Map(
    (options.slices ?? []).map((slice) => [slice.name, slice])
  );
  return games.flatMap((game): HarnessSlice[] => {
    if (game.slice === undefined) return [];
    const slice = replaced.get(game.slice.name) ?? game.slice;
    if (options.knownPuzzles !== true) return [slice];
    const { seedServer: _ownContent, ...withoutContent } = slice;
    return [withoutContent];
  });
}

function liveSessionTables(
  beside: readonly HarnessSlice[] = []
): readonly HarnessSlice[] {
  if (beside.some((slice) => slice.name === 'observatory')) return [];
  return [
    {
      name: 'observatory',
      sub: {
        ...OBSERVATORY_SUB,
        queries: [],
        sessionQueries: [],
        mutations: async () => [],
      },
    },
  ];
}

function gameSessionSlice(
  turnGames: TurnGames,
  games: readonly HarnessGame[]
): HarnessSlice {
  return {
    name: 'game-session',
    sub: createGameSessionSub(turnGames.games),
    client: createMultiplayerLinkClient(turnGames),
    server: (deps) => createGameSessionServer(deps.rooms, turnGames),
    actions: [
      ...new Set([
        ...GAME_SESSION_HARNESS_ACTIONS,
        ...OPPONENT_SEEKING_ACTIONS,
        ...MATCHED_GAME_HARNESS_ACTIONS,
        ...games.flatMap((game) => game.actions ?? []),
      ]),
    ],
  };
}

function gamePuzzleSlices(
  turnGames: TurnGames,
  games: readonly HarnessGame[],
  options: GameSystemOptions,
  definitions: readonly PuzzleGameOffering[]
): HarnessSlice[] {
  return gamePuzzleSubs(definitions).map(
    (sub): HarnessSlice => ({
      name: 'game-puzzle',
      sub,
      client: createPuzzleLinkClient(async () =>
        puzzleLinkGamesOf(turnGames, definitions)
      ),
      server: () => GAME_PUZZLE_SERVER,
      seedServer: gamePuzzleSeeder(turnGames, games, options, definitions),
    })
  );
}

function gamePuzzleSeeder(
  turnGames: TurnGames,
  games: readonly HarnessGame[],
  options: GameSystemOptions,
  definitions: readonly PuzzleGameOffering[]
): NonNullable<HarnessSlice['seedServer']> {
  return async (sqlClient) => {
    if (options.knownPuzzles === true)
      await seedKnownPuzzles(
        sqlClient,
        turnGames,
        games.filter(isTurnHarnessGame)
      );
    await prepareTurnGames(turnGames);
    await sqlClient.transaction((tx) =>
      seedStarterContent(tx, definitions, STARTER_SEEDED_AT)
    );
  };
}

function catalogueSlice(
  turnGames: TurnGames,
  games: readonly HarnessGame[]
): HarnessSlice {
  const [server] = catalogueLoadServers(turnGames);
  return {
    name: 'puzzle-catalogue',
    client: createPuzzleCatalogueClient({
      path: PUZZLE_CATALOGUE_PATH,
      administration: ADMINISTRATION_PATH,
      turnGames,
      clients: games.map((game) => game.client),
    }),
    ...(server === undefined
      ? {}
      : { sub: PUZZLE_CATALOGUE_SUB, server: () => server }),
  };
}

export async function openGameHarness(
  system: ReturnType<typeof gameSystem>,
  options?: OpenHarnessOptions
): Promise<OpenHarness> {
  return withOpponentSearchCleanup(await openHarness(system, options));
}
