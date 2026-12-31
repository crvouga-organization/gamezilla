import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import {
  createPuzzlePacksCatalog,
  type PuzzlePacksCatalog,
} from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import type { SubManifest } from '@product/app-module-shared/manifest';
import { defineSub } from '@product/app-module-shared/manifest';
import type { GameDefinition } from '@product/spaces-shared/game';
import { appendPuzzleInteractionMutation } from './append-puzzle-interaction-mutation';
import { puzzleFeedByIdQuery } from './by-id-query';
import { createContentMutations } from './content-mutations';
import { CONTENT_QUERIES } from './content-query-registry';
import { puzzleFeedInteractionsQuery } from './interactions-query';
import { puzzleFeedNearestQuery, puzzleFeedPoolQuery } from './pool-query';
import {
  puzzleFeedProfileQuery,
  puzzleFeedSettingsQuery,
} from './profile-query';
import { PUZZLE_PRIVACY } from './puzzle-account-privacy';
import { PUZZLE_TABLES } from './puzzle-tables';
import { PUZZLE_TOPIC_MAP } from './puzzle-topic-map';
import {
  preloadBatchedPuzzleRatings,
  ratePuzzleAttemptMutation,
} from './rate-puzzle-attempt-mutation';
import { puzzleFeedRatingEventsQuery } from './rating-events-query';
import { savePuzzleFeedSettingsMutation } from './save-puzzle-feed-settings-mutation';

export const PUZZLE_QUERIES = [
  ...CONTENT_QUERIES,
  puzzleFeedProfileQuery,
  puzzleFeedSettingsQuery,
  puzzleFeedInteractionsQuery,
  puzzleFeedRatingEventsQuery,
  puzzleFeedPoolQuery,
  puzzleFeedNearestQuery,
  puzzleFeedByIdQuery,
] as const;

const PUZZLE_MUTATIONS = [
  appendPuzzleInteractionMutation,
  ratePuzzleAttemptMutation,
  savePuzzleFeedSettingsMutation,
] as const;

async function loadPuzzleMutations(): Promise<readonly Mutation<unknown>[]> {
  await preloadBatchedPuzzleRatings();
  return PUZZLE_MUTATIONS;
}

export const GAME_PUZZLE_SUB = defineSub({
  name: 'game-puzzle',
  accountPrivacy: PUZZLE_PRIVACY,
  tables: PUZZLE_TABLES,
  readsForeign: [],
  topicMap: PUZZLE_TOPIC_MAP,
  sessionQueries: [
    'chessPuzzleProfile',
    'chessPuzzleFeedSettings',
    'chessPuzzleInteractions',
    'chessPuzzleRatingEvents',
  ],
  queries: PUZZLE_QUERIES,
  mutations: loadPuzzleMutations,
});

export type PuzzleGameOffering = Pick<
  GameDefinition,
  'id' | 'turnGame' | 'puzzlePacks'
>;

export function gamePuzzleSubs(
  games: readonly PuzzleGameOffering[]
): readonly SubManifest<'game-puzzle'>[] {
  if (!offersPuzzles(games)) return [];
  const puzzlePacksCatalog = games.flatMap((game) =>
    game.puzzlePacks === undefined
      ? []
      : [{ id: game.id, puzzlePacks: game.puzzlePacks }]
  );
  const catalog = createPuzzlePacksCatalog(puzzlePacksCatalog);
  return [
    defineSub({
      ...GAME_PUZZLE_SUB,
      puzzlePacksCatalog,
      mutations: async () => [
        ...(await loadPuzzleMutations()),
        ...createContentMutations(catalog),
      ],
    }),
  ];
}

function withDeferredCatalog(
  mutation: Mutation<unknown>,
  ensureCatalog: () => Promise<void>
): Mutation<unknown> {
  if (mutation.execution === 'server') return mutation;
  return {
    ...mutation,
    run: async (ctx, args) => {
      await ensureCatalog();
      return mutation.run(ctx, args);
    },
  };
}

export function createDeferredGamePuzzleSub(args: {
  readonly catalog: PuzzlePacksCatalog;
  readonly ensureCatalog: () => Promise<void>;
}): SubManifest<'game-puzzle'> {
  return defineSub({
    ...GAME_PUZZLE_SUB,
    mutations: async () => {
      const contentMutations: readonly Mutation<unknown>[] =
        createContentMutations(args.catalog);
      return [
        ...(await loadPuzzleMutations()),
        ...contentMutations.map((mutation) =>
          withDeferredCatalog(mutation, args.ensureCatalog)
        ),
      ];
    },
  });
}

export function offersPuzzles(games: readonly PuzzleGameOffering[]): boolean {
  return games.some(
    (game) =>
      game.puzzlePacks !== undefined ||
      game.turnGame?.capabilities.puzzles !== undefined
  );
}
