import { ACCOUNT_PRIVACY_SUB } from '@product/account-privacy-shared/sub';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { PUZZLE_CATALOGUE_SUB } from '@product/puzzle-import-shared/catalogue-load-sub';
import { createDeferredGamePuzzleSub } from '@product/game-puzzle-shared/sub';
import { createDeferredGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { NOTIFICATIONS_SUB } from '@product/notifications-shared/sub';
import { OBSERVATORY_SUB } from '@product/observatory-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { SPACES_SUB } from '@product/spaces-shared/sub';
import type { SubManifest } from '@product/app-module-shared/manifest';
import { SYNTHETIC_POPULATION_SUB } from '@product/synthetic-population-shared/sub';
import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type {
  Mutation,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { BOOT_PUZZLE_CONTENTS, loadBootGamePlugins } from './boot-game-plugins';

const MUTATION_SUBS: readonly SubManifest[] = [
  AUTH_SUB,
  ACCOUNT_PRIVACY_SUB,
  PROFILE_SUB,
  CLIENT_CONFIG_SUB,
  SPACES_SUB,
  FRIENDS_SUB,
  NOTIFICATIONS_SUB,
  createDeferredGamePuzzleSub({
    catalog: BOOT_PUZZLE_CONTENTS,
    ensureCatalog: () => loadBootGamePlugins().then(() => undefined),
  }),
  PUZZLE_CATALOGUE_SUB,
  createDeferredGameSessionSub(() =>
    loadBootGamePlugins().then((loaded) => loaded.turnGames)
  ),
  BILLING_SUB,
  PERMISSIONS_SUB,
  SYNTHETIC_POPULATION_SUB,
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
