import { defineSubClient } from '@libs/sub-client-ts/client';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import type { Href } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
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
