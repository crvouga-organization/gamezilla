import { collator } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, For, Show } from 'solid-js';
import type { OnlineFormat, QuickPlayGame } from './quick-play-games';
import type { QuickPlayKind } from './quick-play-kind';

const BASE_SENSITIVITY: Intl.CollatorOptions = { sensitivity: 'base' };

type GameFilter = 'all' | QuickPlayKind;

function compareQuickPlayGames(a: QuickPlayGame, b: QuickPlayGame): number {
  const byName = collator(undefined, BASE_SENSITIVITY).compare(a.name, b.name);
  return byName !== 0
    ? byName
    : collator(undefined, BASE_SENSITIVITY).compare(a.id, b.id);
}

function orderedQuickPlayGames(
  games: readonly QuickPlayGame[]
): readonly QuickPlayGame[] {
  if (games.length <= 1) return games;
  for (let i = 1; i < games.length; i++) {
    const prev = games[i - 1];
    const curr = games[i];
    if (
      prev !== undefined &&
      curr !== undefined &&
      compareQuickPlayGames(prev, curr) > 0
    ) {
      return games.toSorted(compareQuickPlayGames);
    }
  }
  return games;
}

function visibleGames(games: readonly QuickPlayGame[], mode: GameFilter) {
  return orderedQuickPlayGames(games).flatMap((game) => {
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
      { key: 'person', label: t`Online`, testid: 'browse-mode-online' },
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

function GameDetails(props: {
  game: QuickPlayGame;
  kind: QuickPlayKind;
  casual: boolean;
}) {
  const { t } = useLingui();
  const description = () => {
    const format = props.game.online;
    if (props.kind !== 'person' || !format) return props.game.goal;
    const { players, pace } = format;
    if (props.casual) {
      if (pace === 'clock') return t`Casual · ${players} players · 5 min each`;
      if (pace === 'real-time')
        return t`Casual · ${players} players · Real time`;
      return t`Casual · ${players} players · ${pace.turnSeconds}s per turn`;
    }
    if (pace === 'clock') return t`${players} players · Live or daily`;
    if (pace === 'real-time') return t`${players} players · Real time`;
    return t`${players} players · ${pace.turnSeconds} seconds per turn`;
  };
  return <>{description()}</>;
}

type Starts = {
  readonly onPlay: (game: string, kind: QuickPlayKind) => void;
  readonly onFind?: ((game: string, format: OnlineFormat) => void) | undefined;
};

function GameEntry(
  props: Starts & { game: QuickPlayGame; kind: QuickPlayKind }
) {
  const { t } = useLingui();
  const quick = () =>
    props.kind === 'person' && props.onFind ? props.game.online : undefined;
  const title = () => {
    const name = props.game.name;
    if (props.kind === 'computer') return t`${name} · Play a bot`;
    if (props.kind === 'person') return t`${name} · Find match`;
    return t`${name} · Puzzle`;
  };
  const open = () => props.onPlay(props.game.id, props.kind);
  const start = () => {
    const format = quick();
    if (format && props.onFind) props.onFind(props.game.id, format);
    else open();
  };
  return (
    <Entry
      behavior={quick() ? 'perform' : 'open'}
      identity={<GamePicture game={props.game.id} />}
      title={title()}
      description={
        <GameDetails game={props.game} kind={props.kind} casual={!!quick()} />
      }
      pressDataSet={{
        testid: `browse-game-${props.game.id}`,
      }}
      run={start}
      secondaryAction={
        quick() ? (
          <Action
            scope="item"
            purpose="alternative"
            label={t`Settings`}
            name={t`Match settings · ${props.game.name}`}
            dataSet={{ testid: `match-settings-${props.game.id}` }}
            run={open}
          />
        ) : undefined
      }
    />
  );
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

type BrowseGamesProps = Starts & {
  readonly games: readonly QuickPlayGame[];
  readonly onDaily?: (() => void) | undefined;
  readonly onChangeFilter?: (() => void) | undefined;
};

/** A game opens in the named mode. Browsing never creates or joins a space. */
export function BrowseGames(props: BrowseGamesProps): JSX.Element {
  const { t } = useLingui();
  const [filter, choose] = createSignal<GameFilter>('all');
  const options = useModeOptions(() => props.games);
  const visible = createMemo(() => visibleGames(props.games, filter()));
  return (
    <Section purpose="collection" testId="browse-games">
      <Choice<GameFilter>
        purpose="classification"
        accessibleName={t`Filter games by mode`}
        options={options()}
        value={filter()}
        change={(next) => {
          if (next !== filter()) props.onChangeFilter?.();
          choose(next);
        }}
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
              <GameEntry
                game={entry().game}
                kind={entry().kind}
                onPlay={props.onPlay}
                onFind={props.onFind}
              />
            )}
          </For>
        </Collection>
      </Show>
    </Section>
  );
}
