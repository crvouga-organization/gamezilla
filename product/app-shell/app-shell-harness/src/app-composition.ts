import { ACCOUNT_PRIVACY_HARNESS_SLICE } from '@product/account-privacy-harness/account-privacy-harness-slice';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP_AUTH_PROVIDER } from '@product/app-shell-server/app-auth-provider';
import { appSubServers } from '@product/app-shell-server/app-sub-servers';
import { APP } from '@product/app-shell-shared/app-subs';
import { BILLING_HARNESS_ACTIONS } from '@product/billing-harness/billing-actions';
import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { CHESS_HARNESS_ACTIONS } from '@product/chess-puzzle-harness/chess-actions';
import { seedChessPuzzlesForHarness } from '@product/chess-puzzle-harness/chess-harness-seed';
import { nextPuzzleDifferent } from '@product/chess-puzzle-harness/chess-properties';
import { preparePuzzleModelPool } from '@product/chess-puzzle-harness/puzzle-model-pool';
import { FRIENDS_HARNESS_ACTIONS } from '@product/friends-harness/friends-actions';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import { seedHarnessPacks } from '@product/game-puzzle-harness/seed-harness-packs';
import { PROFILE_HARNESS_ACTIONS } from '@product/profile-harness/profile-actions';
import { SEARCH_HARNESS_ACTIONS } from '@product/search-harness/search-actions';
import { searchDoesNotHang } from '@product/search-harness/search-properties';
import { seedSokobanJourneyPacks } from '@product/sokoban-harness/sokoban-journey-packs';
import { createInProcessRoomNode } from '@product/spaces-harness/in-process-room-node';
import { SPACES_HARNESS_ACTIONS } from '@product/spaces-harness/space-actions';
import type { HarnessComposition } from '@product/test-world-harness/composition';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import { changeAvailableSpace, saveLayoutPreferences } from './device-layout';
import {
  followTrail,
  prepareRecoveryCopy,
  recordTrail,
  recoverApp,
} from './privacy-retention';

export const APP_COMPOSITION: HarnessComposition = {
  name: 'app',
  authProvider: APP_AUTH_PROVIDER,
  app: APP,
  clients: APP_SUB_CLIENTS,
  servers: (deps) => appSubServers(deps),
  migratePostgres: async (args) => {
    const { migrateHarnessPostgres } = await import(
      '@product/app-shell-server/migrate-harness-postgres'
    );
    await migrateHarnessPostgres(args);
  },
  migrateFingerprint: 'app reconcilePostgres',
  roomNode: (env, gateway) =>
    createInProcessRoomNode(env, { games: GAME_DEFINITIONS, gateway }),
  seedServer: async (sqlClient) => {
    await seedChessPuzzlesForHarness(sqlClient);
    await seedSokobanJourneyPacks(sqlClient);
    await seedHarnessPacks(
      sqlClient,
      GAME_PUZZLE_PACKS.flatMap(({ gameId }) => {
        if (gameId === 'sokoban') return [];
        const puzzlePacks = GAME_DEFINITIONS.find(
          (entry) => entry.id === gameId
        )?.puzzlePacks;
        const starter = puzzlePacks?.starterPacks?.[0];
        return puzzlePacks && starter
          ? [
              {
                gameId,
                rulesVersion: puzzlePacks.rulesVersion,
                packs: [starter],
              },
            ]
          : [];
      })
    );
  },
  billingOffer: PLUS_MEMBERSHIP_OFFER,
  properties: [searchDoesNotHang, nextPuzzleDifferent],
  actions: [
    preparePuzzleModelPool,
    prepareRecoveryCopy,
    recoverApp,
    recordTrail,
    followTrail,
    changeAvailableSpace,
    saveLayoutPreferences,
    ...(ACCOUNT_PRIVACY_HARNESS_SLICE.actions ?? []),
    ...SPACES_HARNESS_ACTIONS,
    ...CHESS_HARNESS_ACTIONS,
    ...PROFILE_HARNESS_ACTIONS,
    ...SEARCH_HARNESS_ACTIONS,
    ...FRIENDS_HARNESS_ACTIONS,
    ...BILLING_HARNESS_ACTIONS,
  ],
};

export const APP_SYSTEM = defineProductSystem(APP_COMPOSITION);
