import { mutationRegistry } from '@platform/sync-engine-shared/mutations-registry';
import type {
  Mutation,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { SubManifest } from '@product/app-module-shared/manifest';
import { createDeferredGamePuzzleSub } from '@product/game-puzzle-shared/sub';
import { createDeferredGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { PUZZLE_CATALOGUE_SUB } from '@product/puzzle-import-shared/catalogue-load-sub';
import {
  BOOT_PUZZLE_PACKS_CATALOG,
  loadBootGamePlugins,
} from './boot-game-plugins';

import { CORE_SUBS } from './core-subs';
import { appRoster } from './sub-roster';

const MUTATION_SUBS: readonly SubManifest[] = appRoster({
  ...CORE_SUBS,
  'game-puzzle': [
    createDeferredGamePuzzleSub({
      catalog: BOOT_PUZZLE_PACKS_CATALOG,
      ensureCatalog: () => loadBootGamePlugins().then(() => undefined),
    }),
  ],
  'puzzle-catalogue': [PUZZLE_CATALOGUE_SUB],
  'game-session': createDeferredGameSessionSub(() =>
    loadBootGamePlugins().then((loaded) => loaded.turnGames)
  ),
});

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
