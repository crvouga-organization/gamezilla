import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For } from 'solid-js';
import type { QuickPlayGame } from './quick-play-games';
import type { QuickPlayKind } from './quick-play-kind';

type Filter = 'all' | QuickPlayKind;

/** A game opens in the named mode. Browsing never creates or joins a space. */
export function BrowseGames(props: {
  readonly games: readonly QuickPlayGame[];
  readonly onPlay: (game: string, kind: QuickPlayKind) => void;
}): JSX.Element {
  const { t } = useLingui();
  const [filter, choose] = createSignal<Filter>('all');
  const options = createMemo(() => {
    const modes = [
      { key: 'computer', label: t`Bots` },
      { key: 'person', label: t`Online` },
      { key: 'puzzle', label: t`Puzzles` },
    ] as const;
    return [
      { key: 'all' as const, label: t`All games` },
      ...modes.filter(({ key }) =>
        props.games.some((game) => game.kinds.includes(key))
      ),
    ];
  });
  const visible = createMemo(() => {
    const mode = filter();
    return props.games.flatMap((game) => {
      const kind =
        mode === 'all'
          ? game.kinds[0]
          : game.kinds.find((each) => each === mode);
      return kind === undefined ? [] : [{ game, kind }];
    });
  });
  const title = (name: string, kind: QuickPlayKind): string => {
    if (kind === 'computer') return t`${name} · Play a bot`;
    if (kind === 'person') return t`${name} · Find match`;
    return t`${name} · Puzzle`;
  };
  return (
    <Section purpose="collection" testId="browse-games">
      <Choice<Filter>
        purpose="classification"
        accessibleName={t`Filter games by mode`}
        options={options()}
        value={filter()}
        change={choose}
      />
      <Collection scope="topic" title={<Trans>Games</Trans>}>
        <For each={visible()} keyed={(each) => each.game.id}>
          {(entry) => (
            <Entry
              behavior="open"
              identity={<GamePicture game={entry().game.id} />}
              title={title(entry().game.name, entry().kind)}
              description={entry().game.goal}
              pressDataSet={{ testid: `browse-game-${entry().game.id}` }}
              run={() => props.onPlay(entry().game.id, entry().kind)}
            />
          )}
        </For>
      </Collection>
    </Section>
  );
}
