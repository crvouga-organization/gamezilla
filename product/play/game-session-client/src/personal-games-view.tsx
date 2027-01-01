import { t } from '@lingui/core/macro';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SubscribeQueriesHandle } from '@platform/sync-engine-client/sync-engine-port';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { useDeviceBack } from '@platform/ui-semantic-client/semantic-navigation';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import {
  Records,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  Selection as GamePicker,
} from '@platform/ui-semantic-client/semantic-selection';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { CompareGames, groupName, type Selection } from './personal-comparison';
import {
  findGames,
  localDate,
  type PersonalGame,
  type PersonalHistory,
} from './personal-history';

type SpaceHistory = {
  readonly games: readonly { value: string; label: string }[];
  readonly load: (gameId: string) => SubscribeQueriesHandle;
};

type Props = {
  readonly history: PersonalHistory | undefined;
  readonly names: ReadonlyMap<string, string>;
  readonly friends: ReadonlySet<string>;
  readonly onBack: () => void;
  readonly fromSpaces?: SpaceHistory | 'offline' | undefined;
  readonly position?: ((game: PersonalGame) => JSX.Element) | undefined;
};

type ResultProps = { game: PersonalGame; names: Props['names'] };

function Outcome(props: { game: PersonalGame }) {
  const labels = {
    won: t`Won`,
    lost: t`Lost`,
    draw: t`Draw`,
    unscored: t`Unscored`,
  };
  return (
    <Status
      meaning={
        props.game.result === 'won'
          ? 'success'
          : props.game.result === 'lost'
            ? 'destructive'
            : 'neutral'
      }
      label={props.game.timedOut ? t`Lost on time` : labels[props.game.result]}
    />
  );
}

function people(props: ResultProps) {
  return props.game.people
    .map((id) => props.names.get(id) ?? t`Player`)
    .join(', ');
}

function Result(props: ResultProps & { open: (id: string) => void }) {
  const details = createMemo(() => {
    const game = props.game;
    return [
      game.imported ? t`Imported` : '',
      localDate(game.at),
      game.colour && groupName('colour', game.colour, props.names),
      game.clock,
      game.opening,
      game.variant,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  return (
    <Entry
      behavior="open"
      title={[props.game.game, people(props)].filter(Boolean).join(' · ')}
      description={details()}
      value={<Outcome game={props.game} />}
      run={() => props.open(props.game.id)}
      dataSet={{ testid: 'personal-result', sensitive: 'true' }}
    />
  );
}

function GameDetails(props: ResultProps & Pick<Props, 'position'>) {
  const { i18n } = useLingui();
  const facts = createMemo(() => {
    const game = props.game;
    const rating = game.rating;
    return [
      { label: t`Played with`, value: people(props) },
      {
        label: t`Finished`,
        value:
          localDate(game.at) &&
          dateTimeFormat(i18n().locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(game.at),
      },
      { label: t`Source`, value: game.imported && t`Imported` },
      { label: t`Clock`, value: game.clock },
      {
        label: t`Colour`,
        value: game.colour && groupName('colour', game.colour, props.names),
      },
      { label: t`Opening`, value: game.opening },
      { label: t`Variant`, value: game.variant },
      {
        label: t`Opponent`,
        value:
          game.strength && groupName('strength', game.strength, props.names),
      },
      {
        label: rating?.pool,
        value: rating && `${rating.start} → ${rating.start + rating.delta}`,
      },
    ];
  });
  return (
    <Section purpose="workflow" dataSet={{ sensitive: 'true' }}>
      <Section purpose="collectionTitle">
        <Heading purpose="section">{props.game.game}</Heading>
        <Outcome game={props.game} />
      </Section>
      {props.position?.(props.game)}
      <Collection scope="sequence">
        <For each={facts()}>
          {(fact) => (
            <Show when={fact.value}>
              <Entry
                behavior="read"
                title={fact.label}
                value={fact.value}
                valueKind="details"
              />
            </Show>
          )}
        </For>
      </Collection>
    </Section>
  );
}

function ResultSheet(
  props: Pick<Props, 'names' | 'position'> & {
    game: PersonalGame | undefined;
    visible: boolean;
    close: () => void;
  }
) {
  useDeviceBack(
    () => (props.visible ? props.close : undefined),
    '/profile?tab=matches'
  );
  return (
    <Surface
      purpose="history"
      title={t`Game result`}
      visible={props.visible}
      onClose={props.close}
      closeDataSet={{ testid: 'personal-result-close' }}
      dataSet={{ testid: 'personal-game', sensitive: 'true' }}
    >
      <Show
        when={props.game}
        fallback={
          <Narrative purpose="metadata">
            <Trans>This result is no longer available.</Trans>
          </Narrative>
        }
      >
        {(current) => (
          <GameDetails
            game={current()}
            names={props.names}
            position={props.position}
          />
        )}
      </Show>
    </Surface>
  );
}

function Results(
  props: Pick<Props, 'names' | 'position'> & {
    rows: readonly PersonalGame[];
    reset: () => void;
  }
) {
  const [limit, more] = createSignal(8);
  const [opened, open] = createSignal<string>();
  const game = createMemo(() => {
    const id = opened();
    return id === undefined
      ? undefined
      : props.rows.find((row) => row.id === id);
  });
  return (
    <>
      <Show when={!props.rows.length}>
        <Narrative purpose="annotation">
          <Trans>Try another player, opening or date.</Trans>
        </Narrative>
        <Action purpose="support" label={t`Show all games`} run={props.reset} />
      </Show>
      <Collection scope="sequence">
        <For each={props.rows.slice(0, limit())}>
          {(row) => <Result game={row} names={props.names} open={open} />}
        </For>
      </Collection>
      <Show when={props.rows.length > limit()}>
        <Action
          scope="task"
          purpose="support"
          label={t`Show older games`}
          run={() => more((n) => n + 24)}
        />
      </Show>
      <ResultSheet
        visible={opened() !== undefined}
        close={() => open(undefined)}
        game={game()}
        names={props.names}
        position={props.position}
      />
    </>
  );
}

type Filter = 'all' | 'won' | 'lost' | 'draw' | 'imported';
function filters(hasImports: boolean) {
  const options: { key: Filter; label: string }[] = [
    { key: 'all', label: t`All` },
    { key: 'won', label: t`Won` },
    { key: 'lost', label: t`Lost` },
    { key: 'draw', label: t`Draws` },
  ];
  if (hasImports) options.push({ key: 'imported', label: t`Imported` });
  return options;
}

type BrowseProps = Pick<Props, 'names' | 'friends' | 'position'> & {
  history: PersonalHistory;
  query: string;
  clear: () => void;
};

function ResultCount(props: { filtered: boolean; count: number }) {
  return (
    <Heading purpose="section">
      <Show
        when={props.filtered}
        fallback={<Trans>Latest games · {props.count}</Trans>}
      >
        <Plural
          value={props.count}
          one="# matching game"
          other="# matching games"
        />
      </Show>
    </Heading>
  );
}

function GroupFilter(props: {
  names: Props['names'];
  selection: Selection | undefined;
  clear: () => void;
}) {
  return (
    <Show when={props.selection}>
      {(current) => (
        <Action
          scope="item"
          purpose="support"
          label={t`Clear filter · ${groupName(current().by, current().key, props.names)}`}
          run={props.clear}
          dataSet={{ testid: 'personal-clear-group', sensitive: 'true' }}
        />
      )}
    </Show>
  );
}

function Browse(props: BrowseProps) {
  const [filter, setFilter] = createSignal<Filter>('all');
  const [selection, pick] = createSignal<Selection>();
  const term = () =>
    [props.query, filter() === 'all' ? '' : filter()].join(' ').trim();
  const matches = createMemo(() =>
    findGames(props.history, term(), props.names, selection())
  );
  const reset = () => {
    setFilter('all');
    pick(undefined);
    props.clear();
  };
  const hasImports = () =>
    props.history.total.imported > 0 || filter() === 'imported';
  return (
    <Section purpose="sequence">
      <Choice<Filter>
        purpose="classification"
        accessibleName={t`Filter my games`}
        labelledByHeading
        options={filters(hasImports())}
        value={filter()}
        change={setFilter}
        dataSet={{ testid: 'personal-filter' }}
      />
      <GroupFilter
        names={props.names}
        selection={selection()}
        clear={() => pick(undefined)}
      />
      <Section purpose="collectionTitle">
        <ResultCount
          filtered={!!term() || !!selection()}
          count={matches().length}
        />
        <CompareGames
          names={props.names}
          friends={props.friends}
          history={props.history}
          query={term()}
          initial={selection()}
          disabled={!matches().length}
          apply={pick}
        />
      </Section>
      <Results
        rows={matches()}
        names={props.names}
        position={props.position}
        reset={reset}
      />
    </Section>
  );
}

function LoadHistory(props: { source: SpaceHistory }) {
  const { t } = useLingui();
  const [feedback, setFeedback] = createSignal<string>();
  const [pending, setPending] = createSignal(false);
  let active: SubscribeQueriesHandle | undefined;
  onCleanup(() => {
    active?.unsubscribe();
    active = undefined;
  });
  function choose(id: string) {
    const game = props.source.games.find((option) => option.value === id);
    if (!game || active) return;
    const request = props.source.load(id);
    active = request;
    setPending(true);
    setFeedback(t`Looking for ${game.label} games in spaces…`);
    const finish = (ready: boolean) => {
      if (active !== request) return;
      active = undefined;
      request.unsubscribe();
      setPending(false);
      setFeedback(
        ready
          ? t`No recent ${game.label} games were added from spaces.`
          : t`Couldn’t load ${game.label} games. Choose a game to try again.`
      );
    };
    void request.ready.then(finish, () => finish(false));
  }
  return (
    <>
      <Narrative purpose="metadata" update="event">
        {feedback() ?? t`Load recent games you played with others in spaces.`}
      </Narrative>
      <GamePicker
        purpose="answer"
        accessibleName={t`Game history`}
        labelledByHeading
        placeholder={t`Choose a game`}
        question={t`Choose a game`}
        options={props.source.games}
        disabled={pending()}
        value=""
        change={choose}
      />
    </>
  );
}

function EmptyHistory(props: { source: Props['fromSpaces'] }) {
  return (
    <Section purpose="description">
      <Heading purpose="section">
        <Trans>No finished games on this device</Trans>
      </Heading>
      <Show
        when={props.source !== 'offline' && props.source}
        fallback={
          <Narrative purpose="metadata">
            {props.source === 'offline' ? (
              <Trans>
                You’re offline. Reconnect to look for games in spaces.
              </Trans>
            ) : (
              <Trans>Games saved on this device will appear here.</Trans>
            )}
          </Narrative>
        }
      >
        {(source) => <LoadHistory source={source()} />}
      </Show>
    </Section>
  );
}

/** Find and reopen a finished game without leaving the personal archive. */
export function PersonalGamesView(props: Props): JSX.Element {
  const [query, setQuery] = createSignal('');
  return (
    <Directory
      route="personal-games"
      trail={[
        { name: t`Matches`, onClick: props.onBack },
        { name: t`My games and stats` },
      ]}
      tools={
        <Field
          meaning="search"
          name="my-games"
          accessibleName={t`Search my games`}
          placeholder={t`Player, game or opening`}
          help={
            props.history?.rows.length
              ? t`Finished games on this device. Try “timeout” or “2026-04”.`
              : undefined
          }
          value={query()}
          onEdit={setQuery}
          dataSet={{ testid: 'personal-search', sensitive: 'true' }}
        />
      }
    >
      <Records purpose="search">
        <Show
          when={props.history}
          fallback={
            <Narrative purpose="metadata">
              <Trans>Loading games…</Trans>
            </Narrative>
          }
        >
          {(history) => (
            <Show
              when={history().rows.length}
              fallback={<EmptyHistory source={props.fromSpaces} />}
            >
              <Browse
                friends={props.friends}
                names={props.names}
                history={history()}
                query={query()}
                clear={() => setQuery('')}
                position={props.position}
              />
            </Show>
          )}
        </Show>
      </Records>
    </Directory>
  );
}
