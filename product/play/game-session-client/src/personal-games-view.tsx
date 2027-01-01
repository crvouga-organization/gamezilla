import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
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
import { useOptionalRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import {
  Records,
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { RatingHistory } from '@product/game-companion-client/review';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  type Dimension,
  findGames,
  localDate,
  matchingScore,
  type PersonalGame,
  type PersonalHistory,
  ratingTrend,
  type Score,
} from './personal-history';

type Props = {
  readonly history: PersonalHistory | undefined;
  readonly names: ReadonlyMap<string, string>;
  readonly friends: ReadonlySet<string>;
  readonly onBack: () => void;
};
type Selection = { by: Dimension; key: string };

function ScoreLine(props: { score: Score }) {
  const extra = () =>
    props.score.played - props.score.won - props.score.lost - props.score.draw;
  return (
    <>
      <Plural value={props.score.won} one="# win" other="# wins" /> ·{' '}
      <Plural value={props.score.draw} one="# draw" other="# draws" /> ·{' '}
      <Plural value={props.score.lost} one="# loss" other="# losses" />
      <Show when={extra()}>
        {' '}
        · <Trans>{extra()} unscored</Trans>
      </Show>
      <Show when={props.score.flags}>
        {' '}
        · <Trans>{props.score.flags} lost on time</Trans>
      </Show>
      <Show when={props.score.imported}>
        {' '}
        · <Trans>{props.score.imported} imported</Trans>
      </Show>
    </>
  );
}

function groupName(by: Dimension, key: string, names: Props['names']) {
  if (by === 'people') return names.get(key) ?? t`Player`;
  if (by === 'colour') return key === 'white' ? t`White` : t`Black`;
  if (by === 'strength')
    return key === 'stronger'
      ? t`Higher rated`
      : key === 'weaker'
        ? t`Lower rated`
        : t`Same rating`;
  return key;
}

type GroupProps = {
  groups: ReadonlyMap<string, Score>;
  by: Dimension;
  names: Props['names'];
  friends: Props['friends'];
  pick?: (selection: Selection) => void;
};
function sortedGroups(props: GroupProps) {
  return Array.from(props.groups)
    .filter(([key]) => props.by !== 'people' || props.friends.has(key))
    .sort((a, b) => b[1].played - a[1].played);
}
function GroupRows(props: GroupProps) {
  const rows = createMemo(() => sortedGroups(props));
  const [limit, more] = createSignal(8);
  return (
    <Section purpose="sequence">
      <Show when={!rows().length}>
        <Narrative purpose="annotation">
          <Trans>No games with friends on this device yet.</Trans>
        </Narrative>
      </Show>
      <Collection scope="sequence">
        <For each={rows().slice(0, limit())}>
          {([key, score]) => {
            const title = () => groupName(props.by, key, props.names);
            const value = () => (
              <Plural value={score.played} one="# game" other="# games" />
            );
            return (
              <Show
                when={props.pick}
                fallback={
                  <Entry
                    behavior="read"
                    title={title()}
                    value={value()}
                    description={<ScoreLine score={score} />}
                  />
                }
              >
                {(pick) => (
                  <Entry
                    behavior="open"
                    title={title()}
                    description={<ScoreLine score={score} />}
                    value={value()}
                    run={() => pick()({ by: props.by, key })}
                    dataSet={{ testid: 'personal-group', sensitive: 'true' }}
                  />
                )}
              </Show>
            );
          }}
        </For>
      </Collection>
      <Show when={rows().length > limit()}>
        <Action
          scope="task"
          purpose="support"
          label={t`Show more results`}
          run={() => more((n) => n + 16)}
        />
      </Show>
    </Section>
  );
}

function Result(props: { game: PersonalGame; names: Props['names'] }) {
  const labels = {
    won: t`Won`,
    lost: t`Lost`,
    draw: t`Draw`,
    unscored: t`Unscored`,
  };
  const people = () =>
    props.game.people.map((id) => props.names.get(id) ?? t`Player`).join(', ');
  const details = createMemo(() => {
    const game = props.game;
    return [
      game.imported ? t`Imported` : '',
      localDate(game.at),
      game.colour && groupName('colour', game.colour, props.names),
      game.clock,
      game.opening,
      game.variant,
      game.rating &&
        `${game.rating.start} (${game.rating.delta > 0 ? '+' : ''}${game.rating.delta})`,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  return (
    <Entry
      behavior="read"
      title={[props.game.game, people()].filter(Boolean).join(' · ')}
      description={details()}
      value={
        <Status
          meaning={
            props.game.result === 'won'
              ? 'success'
              : props.game.result === 'lost'
                ? 'destructive'
                : 'neutral'
          }
          label={
            props.game.timedOut ? t`Lost on time` : labels[props.game.result]
          }
        />
      }
      dataSet={{ testid: 'personal-result', sensitive: 'true' }}
    />
  );
}

function Results(props: {
  rows: readonly PersonalGame[];
  filtered: boolean;
  names: Props['names'];
}) {
  const [limit, more] = createSignal(8);
  return (
    <Section purpose="sequence">
      <Heading purpose="section">
        <Show when={props.filtered} fallback={<Trans>Latest games</Trans>}>
          <Plural
            value={props.rows.length}
            one="# matching game"
            other="# matching games"
          />
        </Show>
      </Heading>
      <Show when={!props.rows.length}>
        <Narrative purpose="annotation">
          <Trans>Try another player, opening or date.</Trans>
        </Narrative>
      </Show>
      <Collection scope="sequence">
        <For keyed={false} each={props.rows.slice(0, limit())}>
          {(row) => <Result game={row()} names={props.names} />}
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
    </Section>
  );
}

function Trend(props: { pool: string; rows: readonly PersonalGame[] }) {
  const trend = createMemo(() => ratingTrend(props.rows, props.pool));
  return (
    <Section purpose="sequence">
      <RatingHistory
        label={<Trans>Latest starting rating</Trans>}
        rating={String(trend().values.at(-1) ?? '')}
        values={trend().values}
        showChange={false}
      />
      <Narrative purpose="metadata">
        <Trans>Starting ratings, oldest first. Net change {trend().net}.</Trans>
      </Narrative>
    </Section>
  );
}

type Loaded = Pick<Props, 'names' | 'friends'> & { history: PersonalHistory };

function choicesFor(history: PersonalHistory) {
  const choices: { key: Dimension; label: string }[] = [
    { key: 'game', label: t`Game` },
    { key: 'people', label: t`Friends` },
    { key: 'colour', label: t`Colour` },
    { key: 'opening', label: t`Opening` },
    { key: 'clock', label: t`Clock` },
    { key: 'strength', label: t`Opponent` },
    { key: 'pool', label: t`Rating` },
  ];
  return choices.filter(
    ({ key }) => key === 'people' || history.groups[key].size > 0
  );
}

function Overview(
  props: Loaded & {
    by: Dimension;
    change: (by: Dimension) => void;
    pick: (value: Selection) => void;
  }
) {
  return (
    <>
      <Heading purpose="section">
        <Plural
          value={props.history.total.played}
          one="# game"
          other="# games"
        />
      </Heading>
      <Narrative purpose="metadata">
        <ScoreLine score={props.history.total} />
      </Narrative>
      <Choice<Dimension>
        purpose="classification"
        accessibleName={t`Compare results by`}
        options={choicesFor(props.history)}
        value={props.by}
        change={props.change}
        dataSet={{ testid: 'personal-by' }}
      />
      <Show when={props.by === 'strength'}>
        <Narrative purpose="annotation">
          <Trans>
            Compared with the highest rated opponent at the start. Games without
            ratings are left out.
          </Trans>
        </Narrative>
      </Show>
      <GroupRows
        by={props.by}
        names={props.names}
        friends={props.friends}
        groups={props.history.groups[props.by]}
        pick={props.pick}
      />
    </>
  );
}

function Breakdown(
  props: Loaded & { selection: Selection; matches: readonly PersonalGame[] }
) {
  const detail = createMemo(() => ({
    score: props.history.groups[props.selection.by].get(props.selection.key),
    games: props.history.together.get(props.selection.key),
  }));
  return (
    <>
      <Heading purpose="section">
        {groupName(props.selection.by, props.selection.key, props.names)}
      </Heading>
      <Show when={detail().score !== undefined}>
        <Narrative purpose="metadata">
          <ScoreLine score={detail().score ?? matchingScore(props.matches)} />
        </Narrative>
      </Show>
      <Show
        when={props.selection.by === 'people' && detail().games !== undefined}
      >
        <GroupRows
          groups={detail().games ?? new Map()}
          by="game"
          names={props.names}
          friends={props.friends}
        />
      </Show>
      <Show when={props.selection.by === 'pool'}>
        <Trend pool={props.selection.key} rows={props.matches} />
      </Show>
    </>
  );
}

function MatchSummary(props: { score: Score }) {
  return (
    <>
      <Heading purpose="section">
        <Trans>Search results</Trans>
      </Heading>
      <Narrative purpose="metadata">
        <ScoreLine score={props.score} />
      </Narrative>
    </>
  );
}
function Browse(props: Loaded & { query: string }) {
  const [by, change] = createSignal<Dimension>('game');
  const [selection, pick] = createSignal<Selection>();
  const matches = createMemo(() =>
    findGames(props.history, props.query, props.names, selection())
  );
  const score = createMemo(() => matchingScore(matches()), { lazy: true });
  return (
    <Related relationship="observer">
      <Section purpose="sequence">
        <Show
          when={!props.query.trim()}
          fallback={<MatchSummary score={score()} />}
        >
          <Show
            when={selection()}
            fallback={
              <Overview
                history={props.history}
                friends={props.friends}
                names={props.names}
                by={by()}
                change={change}
                pick={pick}
              />
            }
          >
            {(selected) => (
              <Breakdown
                history={props.history}
                names={props.names}
                friends={props.friends}
                selection={selected()}
                matches={matches()}
              />
            )}
          </Show>
        </Show>
        <Show when={selection()}>
          {(current) => (
            <Action
              scope="task"
              purpose="support"
              label={t`Clear filter · ${groupName(current().by, current().key, props.names)}`}
              run={() => pick(undefined)}
            />
          )}
        </Show>
      </Section>
      <Results
        filtered={!!props.query.trim() || !!selection()}
        rows={matches()}
        names={props.names}
      />
    </Related>
  );
}

/** Search past games, compare results and open a game for review. */
export function PersonalGamesView(props: Props): JSX.Element {
  const [query, setQuery] = createSignal('');
  const fromSearch = useOptionalRouter()?.currentHref?.() === '/search';
  return (
    <Directory
      route="personal-games"
      trail={
        fromSearch
          ? [{ name: t`My games and stats` }]
          : [
              { name: t`Matches`, onClick: props.onBack },
              { name: t`My games and stats` },
            ]
      }
      tools={
        <>
          <Field
            meaning="search"
            name="my-games"
            accessibleName={t`Search my games`}
            placeholder={t`Player, result, opening, date or game`}
            value={query()}
            onEdit={setQuery}
            dataSet={{ testid: 'personal-search', sensitive: 'true' }}
          />
          <Show when={fromSearch}>
            <Action
              scope="task"
              purpose="support"
              label={t`Back to search`}
              run={props.onBack}
            />
          </Show>
        </>
      }
    >
      <Records purpose="search">
        <Narrative purpose="annotation">
          <Trans>
            Finished games on this device. Try “won”, “timeout” or a month like
            2026-04.
          </Trans>
        </Narrative>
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
              fallback={
                <Narrative purpose="metadata">
                  <Trans>
                    No finished games here yet. Open a game’s history to load
                    older games.
                  </Trans>
                </Narrative>
              }
            >
              <Browse
                friends={props.friends}
                names={props.names}
                history={history()}
                query={query()}
              />
            </Show>
          )}
        </Show>
      </Records>
    </Directory>
  );
}
