import { requireRequestStore } from '@product/app-shared/request-scope';
import { catalogueSources } from '@product/game-puzzle-catalogue-shared/catalogue-load';
import type { SubServer } from '@product/sub-shared/server';
import { defineSubServer } from '@product/sub-shared/server';
import { getOperationObjects } from '@platform/sync-engine-server/operation-objects';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { createCatalogueLoadConsumer } from './catalogue-load-consumer';
import {
  catalogueSourceRunner,
  uploadCatalogueSourceExecutor,
} from './catalogue-source-executor';

export function catalogueLoadServers(games: TurnGames): readonly SubServer[] {
  const offers = catalogueSources(games);
  if (offers.length === 0) return [];
  const consumer = createCatalogueLoadConsumer(games);
  return [
    defineSubServer({
      name: 'puzzle-catalogue',
      registerOutbox(registry) {
        registry.register(consumer);
      },
      queryRunners: [
        catalogueSourceRunner(offers, () => requireRequestStore().objectStore),
      ],
      mutationExecutors: [
        uploadCatalogueSourceExecutor(offers, getOperationObjects),
      ],
    }),
  ];
}
