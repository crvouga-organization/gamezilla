import { deferredComponent } from '@platform/async-client/deferred-component';
import { deferredModule } from '@platform/async-shared/deferred';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import { defineSubClient } from '@product/app-module-client/client';
import {
  type CatalogueSourceOffer,
  catalogueSources,
} from '@product/puzzle-import-shared/catalogue-load';
import { createComponent } from 'solid-js';
import type { CatalogueLoadCopy } from './catalogue-load-client';
import type { PuzzleFeedClient } from './puzzle-feed-client';

const GAMES_PAGE = deferredModule(() => import('./catalogue-games-route'));
const LOAD_PAGE = deferredModule(() => import('./catalogue-load-route'));

export type CatalogueGameClient = {
  readonly id: string;
  readonly puzzleFeed?: Pick<PuzzleFeedClient, 'catalogue'> | undefined;
};

export type CatalogueGamesSource = {
  readonly turnGames: TurnGames;
  readonly clients: readonly CatalogueGameClient[];
};

type CatalogueGame = {
  readonly id: string;
  readonly offer: CatalogueSourceOffer;
  readonly copy: CatalogueLoadCopy;
};

export function catalogueGamePath(path: Href, gameId: string): Href {
  return `${path}/${gameId}`;
}

function catalogueGames(
  turnGames: TurnGames,
  clients: readonly CatalogueGameClient[]
): readonly CatalogueGame[] {
  return catalogueSources(turnGames).flatMap((offer) => {
    const id = turnGames.games.find(
      (registered) =>
        registered.capabilities.puzzles?.namespace === offer.namespace
    )?.rules.id;
    const copy = clients.find((client) => client.id === id)?.puzzleFeed
      ?.catalogue;
    return id === undefined || copy === undefined ? [] : [{ id, offer, copy }];
  });
}

type PuzzleCatalogueOptions =
  | {
      readonly path: Href;
      readonly administration: Href;
      readonly turnGames: TurnGames;
      readonly clients: readonly CatalogueGameClient[];
    }
  | {
      readonly path: Href;
      readonly administration: Href;
      readonly loadGames: () => Promise<CatalogueGamesSource>;
    };

type DeferredCatalogueOptions = {
  readonly path: Href;
  readonly administration: Href;
  readonly loadGames: () => Promise<CatalogueGamesSource>;
};

async function loadDeferredCatalogueList(
  options: DeferredCatalogueOptions
): Promise<readonly CatalogueGame[]> {
  const source = await options.loadGames();
  return catalogueGames(source.turnGames, source.clients);
}

export async function loadDeferredCatalogueGamesDefault(
  options: DeferredCatalogueOptions
) {
  const [{ CatalogueGamesRoute }, games] = await Promise.all([
    GAMES_PAGE.load(),
    loadDeferredCatalogueList(options),
  ]);
  return {
    default: () =>
      createComponent(CatalogueGamesRoute, {
        administration: options.administration,
        games: games.map((game) => ({
          id: game.id,
          title: game.copy.title(),
          caption: game.copy.subtitle(),
        })),
        gamePath: (gameId) => catalogueGamePath(options.path, gameId),
      }),
  };
}

export async function loadDeferredCatalogueLoadDefault(
  options: DeferredCatalogueOptions
) {
  const [{ CatalogueGameOrListRoute }, games] = await Promise.all([
    LOAD_PAGE.load(),
    loadDeferredCatalogueList(options),
  ]);
  return {
    default: () =>
      createComponent(CatalogueGameOrListRoute, {
        administration: options.administration,
        catalogues: options.path,
        games,
        gamePath: (gameId) => catalogueGamePath(options.path, gameId),
      }),
  };
}

function createDeferredCatalogueClient(options: DeferredCatalogueOptions) {
  return defineSubClient({
    name: 'puzzle-catalogue',
    routes: [
      {
        path: options.path,
        component: deferredComponent(() =>
          loadDeferredCatalogueGamesDefault(options)
        ),
      },
      {
        path: catalogueGamePath(options.path, ':gameId'),
        component: deferredComponent(() =>
          loadDeferredCatalogueLoadDefault(options)
        ),
      },
    ],
  });
}

export function createPuzzleCatalogueClient(options: PuzzleCatalogueOptions) {
  if ('loadGames' in options) {
    return createDeferredCatalogueClient(options);
  }
  const games = catalogueGames(options.turnGames, options.clients);
  return defineSubClient({
    name: 'puzzle-catalogue',
    routes: [
      {
        path: options.path,
        component: deferredComponent(async () => {
          const { CatalogueGamesRoute } = await GAMES_PAGE.load();
          return {
            default: () =>
              createComponent(CatalogueGamesRoute, {
                administration: options.administration,
                games: games.map((game) => ({
                  id: game.id,
                  title: game.copy.title(),
                  caption: game.copy.subtitle(),
                })),
                gamePath: (gameId) => catalogueGamePath(options.path, gameId),
              }),
          };
        }),
      },
      ...games.map((game) => ({
        path: catalogueGamePath(options.path, game.id),
        component: deferredComponent(async () => {
          const { CatalogueLoadRoute } = await LOAD_PAGE.load();
          return {
            default: () =>
              createComponent(CatalogueLoadRoute, {
                offer: game.offer,
                copy: game.copy,
                catalogues: options.path,
              }),
          };
        }),
      })),
    ],
  });
}
