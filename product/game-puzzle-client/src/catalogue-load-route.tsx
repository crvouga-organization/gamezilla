import type { CatalogueSourceOffer } from '@product/game-puzzle-catalogue-shared/catalogue-load';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { CatalogueGamesRoute } from './catalogue-games-route';
import { catalogueLoadClient } from './catalogue-load';
import type { CatalogueLoadCopy } from './catalogue-load-client';
import { CatalogueLoadScreen } from './catalogue-load-screen';

/**
 * The loader of a game's catalogue file, as a page under the choice of
 * game (`catalogues`).
 */
export function CatalogueLoadRoute(props: {
  readonly offer: CatalogueSourceOffer;
  readonly copy: CatalogueLoadCopy;
  readonly catalogues: Href;
}): JSX.Element {
  const client = untrack(() => catalogueLoadClient(props.offer, props.copy));
  return (
    <CatalogueLoadScreen
      client={client}
      frame={{
        kind: 'route',
        parent: {
          name: <Trans>Puzzle catalogues</Trans>,
          href: props.catalogues,
        },
      }}
    />
  );
}

export type DeferredCatalogueEntry = {
  readonly id: string;
  readonly offer: CatalogueSourceOffer;
  readonly copy: CatalogueLoadCopy;
};

export function CatalogueGameOrListRoute(props: {
  readonly administration: Href;
  readonly catalogues: Href;
  readonly games: readonly DeferredCatalogueEntry[];
  readonly gamePath: (gameId: string) => Href;
}): JSX.Element {
  const params = useLocalSearchParams<{ gameId?: string }>();
  const matched = createMemo(() =>
    props.games.find((entry) => entry.id === params().gameId)
  );
  return (
    <Show
      when={matched()}
      fallback={
        <CatalogueGamesRoute
          administration={props.administration}
          games={props.games.map((entry) => ({
            id: entry.id,
            title: entry.copy.title(),
            caption: entry.copy.subtitle(),
          }))}
          gamePath={props.gamePath}
        />
      }
    >
      {(game) => (
        <CatalogueLoadRoute
          offer={game().offer}
          copy={game().copy}
          catalogues={props.catalogues}
        />
      )}
    </Show>
  );
}
