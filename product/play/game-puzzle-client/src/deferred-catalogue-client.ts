import { deferredComponent } from '@platform/async-client/deferred-component';
import { deferredModule } from '@platform/async-shared/deferred';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import { defineSubClient } from '@product/app-module-client/client';
import type { CatalogueGamesSource } from './puzzle-catalogue-client';

const PUZZLE_CATALOGUE_CLIENT = deferredModule(
  () => import('./puzzle-catalogue-client')
);

export type DeferredCatalogueClientOptions = {
  readonly path: Href;
  readonly administration: Href;
  readonly loadGames: () => Promise<CatalogueGamesSource>;
};

export function createDeferredPuzzleCatalogueClient(
  options: DeferredCatalogueClientOptions
) {
  return defineSubClient({
    name: 'puzzle-catalogue',
    routes: [
      {
        path: options.path,
        component: deferredComponent(() =>
          PUZZLE_CATALOGUE_CLIENT.load().then((m) =>
            m.loadDeferredCatalogueGamesDefault(options)
          )
        ),
      },
      {
        path: `${options.path}/:gameId`,
        component: deferredComponent(() =>
          PUZZLE_CATALOGUE_CLIENT.load().then((m) =>
            m.loadDeferredCatalogueLoadDefault(options)
          )
        ),
      },
    ],
  });
}
