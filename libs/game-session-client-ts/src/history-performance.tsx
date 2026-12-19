import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Section,
  type Topic,
  Topics,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { clockBand } from './history-clock';
import {
  type Choice,
  Choices,
  countResult,
  sortedChoices,
} from './history-explorer';
import { RatingBreakdown, ratingLabel } from './history-ratings';

import { hasRivals, rivalGroups } from './history-rivals';

type Dimension =
  | 'player'
  | 'balance'
  | 'rating'
  | 'format'
  | 'side'
  | 'clock'
  | 'opponent'
  | 'ending';
export type PerformanceView = { dimension: Dimension; label?: string } | null;

function opponent(row: GameHistoryRow) {
  const players = row.players;
  if (players.length && players.every((p) => p.bot)) return t`Bot`;
  if (players.some((p) => p.local)) return t`On this device`;
  if (players.some((p) => p.bot)) return t`Players and bots`;
  if (
    !players.length ||
    players.some((p) => !/^\d{1,5}\??$/.test(p.rating ?? ''))
  )
    return t`Rating unavailable`;
  if (players.some((p) => p.rating?.endsWith('?')))
    return t`Provisional rating`;
  const rating = Math.max(...players.map((p) => Number(p.rating)));
  const start = Math.floor(rating / 200) * 200;
  return start + '–' + (start + 199);
}

function group(
  row: GameHistoryRow,
  dimension: Exclude<Dimension, 'rating' | 'balance' | 'player'>
) {
  switch (dimension) {
    case 'side':
      return row.side || t`Unspecified side`;
    case 'format':
      return row.variant || t`Unknown format`;
    case 'clock':
      return row.clock || t`No clock recorded`;
    case 'opponent':
      return opponent(row);
    case 'ending':
      return row.label || t`Other ending`;
  }
}

export function performanceGroups(
  rows: readonly GameHistoryRow[],
  dimension: Dimension,
  names?: ReadonlyMap<string, string>
) {
  if (dimension === 'player') return rivalGroups(rows, names);
  const groups = new Map<string, Choice>();
  const games = new Map<string, GameHistoryRow[]>();
  for (const row of rows) {
    if (!row.outcome || row.outcome === 'cancelled' || row.outcome === 'team')
      continue;
    const label =
      dimension === 'balance'
        ? clockBand(row.clockShare)
        : dimension === 'rating'
          ? ratingLabel(row.ratingSample?.pool)
          : group(row, dimension);
    if (!label) continue;
    countResult(groups, label, row.outcome);
    const list = games.get(label) ?? [];
    list.push(row);
    games.set(label, list);
  }
  return { choices: sortedChoices(groups), games };
}

function BreakdownDescription(props: { dimension: Dimension }): JSX.Element {
  if (props.dimension === 'balance')
    return (
      <Narrative purpose="metadata" update="event">
        <Trans>
          Your time left at the end of each game, compared with your starting
          time. Increments count toward the final balance. Choose a group to
          review those games.
        </Trans>
      </Narrative>
    );
  return (
    <Narrative purpose="metadata" update="event">
      {props.dimension === 'player' ? (
        <Trans>
          Your results in games with each player. Games with several opponents
          appear under each of them.
        </Trans>
      ) : props.dimension === 'rating' ? (
        <Trans>Choose a rating to review the matching games loaded here.</Trans>
      ) : props.dimension === 'opponent' ? (
        <Trans>
          Grouped by the highest opposing rating. Unrated and provisional games
          are outside the rating bands.
        </Trans>
      ) : (
        <Trans>
          Your results in matching games. Select a group to review its games.
        </Trans>
      )}
    </Narrative>
  );
}

function PerformanceChoices(props: {
  choices: readonly Choice[];
  choose: (label: string) => void;
}): JSX.Element {
  return (
    <Show
      when={props.choices.length}
      fallback={
        <Narrative purpose="metadata">
          <Trans>No personal results match this search.</Trans>
        </Narrative>
      }
    >
      <Choices
        testId="performance-group"
        choices={props.choices}
        choose={props.choose}
      />
    </Show>
  );
}

function performanceTopics(props: {
  historyHasFormats: boolean;
  hasRatings: boolean;
  hasClock: boolean;
  hasPlayers: boolean;
  view: NonNullable<PerformanceView>;
}): Topic<Dimension>[] {
  return [
    { value: 'side', label: t`Side` },
    ...(props.historyHasFormats
      ? [{ value: 'format' as const, label: t`Format` }]
      : []),
    ...(props.hasRatings || props.view.dimension === 'rating'
      ? [
          {
            value: 'rating' as const,
            label: t`Ratings`,
            testId: 'history-ratings',
          },
        ]
      : []),
    { value: 'clock', label: t`Clock` },
    ...(props.hasClock || props.view.dimension === 'balance'
      ? [
          {
            value: 'balance' as const,
            label: t`Time left`,
            testId: 'history-time-left',
          },
        ]
      : []),
    ...(props.hasPlayers || props.view.dimension === 'player'
      ? [
          {
            value: 'player' as const,
            label: t`Players`,
            testId: 'history-players',
          },
        ]
      : []),
    { value: 'opponent', label: t`Opponent` },
    { value: 'ending', label: t`Ending` },
  ];
}

type BreakdownProps = {
  names: GameHistoryScreenViewProps['names'];
  rows: readonly GameHistoryRow[];
  historyHasFormats: boolean;
  hasRatings: boolean;
  hasClock: boolean;
  hasPlayers: boolean;
  onSelect: GameHistoryScreenViewProps['onSelect'];
  view: NonNullable<PerformanceView>;
  change: (next: PerformanceView) => void;
  records: (rows: readonly GameHistoryRow[]) => JSX.Element;
};

function Breakdown(props: BreakdownProps): JSX.Element {
  const groups = createMemo(() =>
    performanceGroups(props.rows, props.view.dimension, props.names)
  );
  const title = (key: string) =>
    groups().choices.find((choice) => (choice.key ?? choice.label) === key)
      ?.label ?? t`No matching games`;
  const choose = (label: string) =>
    props.change({ dimension: props.view.dimension, label });
  return (
    <Topics<Dimension>
      purpose="sections"
      label={t`Compare your results`}
      topics={performanceTopics(props)}
      current={props.view.dimension}
      choose={(dimension) => props.change({ dimension })}
    >
      {(dimension) => (
        <>
          <BreakdownDescription dimension={dimension} />
          <Show
            when={props.view.label}
            fallback={
              <PerformanceChoices choices={groups().choices} choose={choose} />
            }
          >
            {(label) => (
              <>
                <Action
                  purpose="support"
                  scope="item"
                  label={t`All groups`}
                  run={() => props.change({ dimension })}
                />
                <Narrative purpose="metadata" update="event">
                  {title(label())} · {groups().games.get(label())?.length ?? 0}
                </Narrative>
                <Show
                  when={dimension === 'rating'}
                  fallback={props.records(groups().games.get(label()) ?? [])}
                >
                  <RatingBreakdown
                    rows={groups().games.get(label()) ?? []}
                    onSelect={props.onSelect}
                    records={props.records}
                  />
                </Show>
              </>
            )}
          </Show>
        </>
      )}
    </Topics>
  );
}

export function Performance(props: {
  history: GameHistoryScreenViewProps;
  rows: readonly GameHistoryRow[];
  records: (rows: readonly GameHistoryRow[]) => JSX.Element;
  explore: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const [local, setLocal] = createSignal<PerformanceView>(null);
  const view = () =>
    props.history.performance === undefined
      ? local()
      : props.history.performance;
  const change = (next: PerformanceView) =>
    (props.history.onPerformance ?? setLocal)(next);
  return (
    <>
      <Section purpose="quickActions">
        <Show
          when={
            view() ||
            props.rows.some(
              (r) =>
                r.outcome && r.outcome !== 'cancelled' && r.outcome !== 'team'
            )
          }
        >
          <Action
            purpose="support"
            scope="item"
            dataSet={{ testid: 'history-compare' }}
            label={view() ? t`Close breakdown` : t`Compare results`}
            run={() => change(view() ? null : { dimension: 'side' })}
          />
        </Show>
        <Show when={!view()}>{props.explore}</Show>
      </Section>
      <Show when={view()} fallback={props.children}>
        {(current) => (
          <Breakdown
            names={props.history.names}
            hasPlayers={hasRivals(props.history.records)}
            hasClock={props.history.records.some(
              (row) => row.clockShare !== undefined
            )}
            hasRatings={props.history.records.some(
              (r) => r.ratingSample !== undefined
            )}
            onSelect={props.history.onSelect}
            historyHasFormats={props.history.records.some((r) => r.variant)}
            view={current()}
            change={change}
            rows={props.rows}
            records={props.records}
          />
        )}
      </Show>
    </>
  );
}
