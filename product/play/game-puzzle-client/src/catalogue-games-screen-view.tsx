import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Empty,
  Restriction,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { For, Match, Switch } from 'solid-js';

export type CatalogueGameEntry = {
  readonly id: string;
  readonly title: JSX.Element;
  readonly caption: JSX.Element;
};

export type CatalogueGamesScreenViewProps = {
  readonly administration: Href;
  /** Every game whose puzzles load from a file, in registration order. */
  readonly games: readonly CatalogueGameEntry[];
  /** Why this person may not load puzzles; absent when they may. */
  readonly denial?: DenialView | undefined;
  readonly onOpen: (gameId: string) => void;
};

/**
 * The choice of game for loading puzzle catalogues, under Administration:
 * one row per game whose puzzles load from a file, each opening that game's
 * loader. With no such game it says so; a person who may not load puzzles
 * sees why instead.
 */
export function CatalogueGamesScreenView(
  props: CatalogueGamesScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="catalogue-games"
      trail={[
        { name: <Trans>Administration</Trans>, href: props.administration },
        { name: <Trans>Puzzle catalogues</Trans> },
      ]}
    >
      <Switch>
        <Match when={props.denial} keyed>
          {(denial) => <Restriction denial={denial} />}
        </Match>
        <Match when={props.games.length === 0}>
          <Empty
            scope="page"
            title={<Trans>No game loads puzzles from a file</Trans>}
            body={
              <Trans>
                A game that offers a puzzle file appears here, ready to load.
              </Trans>
            }
            dataSet={{ testid: 'catalogue-games-empty' }}
          />
        </Match>
        <Match when={props.games.length > 0}>
          <Collection scope="topic" title={<Trans>Choose a game</Trans>}>
            <For each={props.games}>
              {(game) => (
                <Entry
                  behavior="open"
                  identity={<Subject subject="puzzle" />}
                  title={game.title}
                  description={game.caption}
                  run={() => props.onOpen(game.id)}
                  dataSet={{ testid: `catalogue-game-${game.id}` }}
                />
              )}
            </For>
          </Collection>
        </Match>
      </Switch>
    </Page>
  );
}
