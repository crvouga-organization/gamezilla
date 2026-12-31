import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type {
  Mutation,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { ACCOUNT_PRIVACY_SUB } from '@product/account-privacy-shared/sub';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import type { SubManifest } from '@product/app-module-shared/manifest';
import { AUTH_MUTATIONS } from '@product/auth-shared/mutations';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FRIENDS_MUTATIONS } from '@product/friends-shared/mutations';
import { createDeferredGamePuzzleSub } from '@product/game-puzzle-shared/sub';
import { createDeferredGameSessionSub } from '@product/game-session-app-module-shared/deferred-sub';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PROFILE_MUTATIONS } from '@product/profile-shared/mutations';
import { PUZZLE_CATALOGUE_SUB } from '@product/puzzle-import-shared/catalogue-load-sub';
import { SPACE_MUTATIONS } from '@product/spaces-shared/mutations';
import {
  BOOT_PUZZLE_PACKS_CATALOG,
  loadBootGamePlugins,
} from './boot-game-plugins';

const MUTATION_SUBS: readonly Pick<SubManifest, 'mutations'>[] = [
  { mutations: async () => AUTH_MUTATIONS },
  ACCOUNT_PRIVACY_SUB,
  { mutations: async () => PROFILE_MUTATIONS },
  CLIENT_CONFIG_SUB,
  { mutations: async () => SPACE_MUTATIONS },
  { mutations: async () => FRIENDS_MUTATIONS },
  NOTIFICATIONS_SUB,
  createDeferredGamePuzzleSub({
    catalog: BOOT_PUZZLE_PACKS_CATALOG,
    ensureCatalog: () => loadBootGamePlugins().then(() => undefined),
  }),
  PUZZLE_CATALOGUE_SUB,
  createDeferredGameSessionSub(() =>
    loadBootGamePlugins().then((loaded) => loaded.turnGames)
  ),
  BILLING_SUB,
  PERMISSIONS_SUB,
  OBSERVATORY_SUB,
];

const mutationCache: { pending: Promise<MutationRegistry> | null } = {
  pending: null,
};

export function loadAppMutations(): Promise<MutationRegistry> {
  if (mutationCache.pending === null) {
    const load = Promise.all(MUTATION_SUBS.map((sub) => sub.mutations())).then(
      (groups) => {
        const all: Mutation<unknown>[] = [];
        for (const group of groups) all.push(...group);
        return mutationRegistry(all);
      },
      (error: unknown) => {
        if (mutationCache.pending === load) mutationCache.pending = null;
        throw error;
      }
    );
    mutationCache.pending = load;
  }
  return mutationCache.pending;
}
