import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  For,
  Show,
  type Signal,
  untrack,
} from 'solid-js';
import type { GameFound } from './game-search';
import type { QuickPlayGame } from './quick-play-games';
import type { QuickPlayKind } from './quick-play-kind';

export type GameFilter = 'all' | QuickPlayKind;

function visibleGames(
  games: readonly QuickPlayGame[],
  named: readonly GameFound[] | undefined,
  mode: GameFilter
) {
  const choices =
    named
      ?.filter(({ starts }) => starts !== 'puzzle' || mode === 'puzzle')
      .map(({ game }) => game) ?? games;
  return choices.flatMap((game) => {
    const kind =
      mode === 'all' ? game.kinds[0] : game.kinds.find((each) => each === mode);
    return kind === undefined ? [] : [{ game, kind }];
  });
}

function useModeOptions(games: Accessor<readonly QuickPlayGame[]>) {
  const { t } = useLingui();
  return createMemo(() => {
    const modes = [
      { key: 'computer', label: t`Bots` },
      { key: 'person', label: t`Online` },
      { key: 'puzzle', label: t`Puzzles`, testid: 'browse-mode-puzzle' },
    ] as const;
    return [
      { key: 'all' as const, label: t`All games` },
      ...modes.filter(({ key }) =>
        games().some((game) => game.kinds.includes(key))
      ),
    ];
  });
}

function GameDetails(props: { game: QuickPlayGame; kind: QuickPlayKind }) {
  const { t } = useLingui();
  const description = () => {
    const format = props.game.online;
    if (props.kind !== 'person' || !format) return props.game.goal;
    const { players, pace } = format;
    if (pace === 'clock') return t`${players} players · Live or daily`;
    if (pace === 'real-time') return t`${players} players · Real time`;
    return t`${players} players · ${pace.turnSeconds} seconds per turn`;
  };
  return <>{description()}</>;
}

function DailyPuzzlesEntry(props: {
  readonly open: (() => void) | undefined | false;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.open}>
      {(openDaily) => (
        <Entry
          behavior="open"
          topic="gameChoices"
          title={t`Daily Puzzles`}
          description={t`Today’s puzzles and past days`}
          pressDataSet={{ testid: 'daily-puzzles-entry' }}
          run={() => openDaily()()}
        />
      )}
    </Show>
  );
}

type BrowseGamesProps = {
  readonly games: readonly QuickPlayGame[];
  readonly onDaily?: (() => void) | undefined;
  readonly selection?: Signal<GameFilter>;
  readonly named?: readonly GameFound[];
  readonly onPlay: (game: string, kind: QuickPlayKind) => void;
};

/** A game opens in the named mode. Browsing never creates or joins a space. */
export function BrowseGames(props: BrowseGamesProps): JSX.Element {
  const { t } = useLingui();
  const [filter, choose] =
    untrack(() => props.selection) ?? createSignal<GameFilter>('all');
  const options = useModeOptions(() => props.games);
  const visible = createMemo(() =>
    visibleGames(props.games, props.named, filter())
  );
  const title = (name: string, kind: QuickPlayKind): string => {
    if (kind === 'computer') return t`${name} · Play a bot`;
    if (kind === 'person') return t`${name} · Find match`;
    return t`${name} · Puzzle`;
  };
  return (
    <Section
      purpose="collection"
      testId={props.named ? 'game-found' : 'browse-games'}
    >
      <Choice<GameFilter>
        purpose="classification"
        accessibleName={t`Filter games by mode`}
        options={options()}
        value={filter()}
        change={choose}
      />
      <Show
        when={visible().length > 0}
        fallback={
          <Narrative purpose="annotation" update="event">
            <Trans>No games match this mode. Try All games.</Trans>
          </Narrative>
        }
      >
        <Collection scope="topic" title={<Trans>Games</Trans>}>
          <DailyPuzzlesEntry open={filter() === 'puzzle' && props.onDaily} />
          <For each={visible()} keyed={(each) => each.game.id}>
            {(entry) => (
              <Entry
                behavior="open"
                identity={<GamePicture game={entry().game.id} />}
                title={title(entry().game.name, entry().kind)}
                description={
                  <GameDetails game={entry().game} kind={entry().kind} />
                }
                pressDataSet={{
                  testid: `${props.named ? 'game-found' : 'browse-game'}-${entry().game.id}`,
                }}
                run={() => props.onPlay(entry().game.id, entry().kind)}
              />
            )}
          </For>
        </Collection>
      </Show>
    </Section>
  );
}
