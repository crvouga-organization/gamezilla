import { defineSubClient } from '@libs/sub-client-ts/client';
import type { Href } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { lazy } from 'solid-js';
import type { CatalogueGamesSource } from './puzzle-catalogue-client';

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
        component: lazy(() =>
          import('./puzzle-catalogue-client').then((m) =>
            m.loadDeferredCatalogueGamesDefault(options)
          )
        ),
      },
      {
        path: `${options.path}/:gameId`,
        component: lazy(() =>
          import('./puzzle-catalogue-client').then((m) =>
            m.loadDeferredCatalogueLoadDefault(options)
          )
        ),
      },
    ],
  });
}
