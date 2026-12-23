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
import { createMemo, Match, Show, Switch } from 'solid-js';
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
import { formGroups, hasForm } from './history-form';
import { RatingBreakdown, ratingLabel } from './history-ratings';
import { hasRivals, rivalGroups } from './history-rivals';
import { HistoryTurns } from './history-turns';

type Dimension =
  | 'form'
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
  return `${start}–${start + 199}`;
}

const groupLabel: Record<
  Exclude<Dimension, 'player' | 'form'>,
  (row: GameHistoryRow) => string | undefined
> = {
  balance: (row) => clockBand(row.clockShare),
  rating: (row) => ratingLabel(row.ratingSample?.pool),
  side: (row) =>
    row.side && row.side.length > 0 ? row.side : t`Unspecified side`,
  format: (row) =>
    row.variant && row.variant.length > 0 ? row.variant : t`Unknown format`,
  clock: (row) =>
    row.clock && row.clock.length > 0 ? row.clock : t`No clock recorded`,
  opponent,
  ending: (row) =>
    row.label && row.label.length > 0 ? row.label : t`Other ending`,
};

export function performanceGroups(
  rows: readonly GameHistoryRow[],
  dimension: Dimension,
  names?: ReadonlyMap<string, string>
) {
  if (dimension === 'form') return formGroups(rows);
  if (dimension === 'player') return rivalGroups(rows, names);
  const groups = new Map<string, Choice>();
  const games = new Map<string, GameHistoryRow[]>();
  for (const row of rows) {
    if (!row.outcome || row.outcome === 'cancelled' || row.outcome === 'team')
      continue;
    const label = groupLabel[dimension](row);
    if (!label) continue;
    countResult(groups, label, row.outcome);
    const list = games.get(label) ?? [];
    list.push(row);
    games.set(label, list);
  }
  return { choices: sortedChoices(groups), games };
}

function BreakdownDescription(props: { dimension: Dimension }): JSX.Element {
  return (
    <Narrative purpose="metadata" update="event">
      <Switch
        fallback={
          <Trans>
            Your results in matching games. Select a group to review its games.
          </Trans>
        }
      >
        <Match when={props.dimension === 'form'}>
          <Trans>
            Compare the latest 10 games with the 10 before them. Runs count only
            dated results in this selection. Ties show the most recent run.
          </Trans>
        </Match>
        <Match when={props.dimension === 'balance'}>
          <Trans>
            Your time left at the end of each game, compared with your starting
            time. Increments count toward the final balance. Choose a group to
            review those games.
          </Trans>
        </Match>
        <Match when={props.dimension === 'player'}>
          <Trans>
            Your results in games with each player. Games with several opponents
            appear under each of them.
          </Trans>
        </Match>
        <Match when={props.dimension === 'rating'}>
          <Trans>
            Choose a rating to review the matching games loaded here.
          </Trans>
        </Match>
        <Match when={props.dimension === 'opponent'}>
          <Trans>
            Grouped by the highest opposing rating. Unrated and provisional
            games are outside the rating bands.
          </Trans>
        </Match>
      </Switch>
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

function performanceTopics(
  rows: readonly GameHistoryRow[],
  current: Dimension
) {
  const topics: Topic<Dimension>[] = [{ value: 'side', label: t`Side` }];
  if (current === 'form' || rows.some(hasForm))
    topics.push({ value: 'form', label: t`Form`, testId: 'history-form' });
  if (rows.some((row) => row.variant))
    topics.push({ value: 'format', label: t`Format` });
  if (
    current === 'rating' ||
    rows.some((row) => row.ratingSample !== undefined)
  )
    topics.push({
      value: 'rating',
      label: t`Ratings`,
      testId: 'history-ratings',
    });
  topics.push({ value: 'clock', label: t`Clock` });
  if (current === 'balance' || rows.some((row) => row.clockShare !== undefined))
    topics.push({
      value: 'balance',
      label: t`Time left`,
      testId: 'history-time-left',
    });
  if (current === 'player' || hasRivals(rows))
    topics.push({
      value: 'player',
      label: t`Players`,
      testId: 'history-players',
    });
  topics.push(
    { value: 'opponent', label: t`Opponent` },
    { value: 'ending', label: t`Ending` }
  );
  return topics;
}

type BreakdownProps = {
  history: GameHistoryScreenViewProps;
  rows: readonly GameHistoryRow[];
  view: NonNullable<PerformanceView>;
  records: (rows: readonly GameHistoryRow[]) => JSX.Element;
};

function useBreakdown(props: BreakdownProps) {
  const current = createMemo(() => props.view.dimension);
  const groups = createMemo(() =>
    performanceGroups(
      props.rows,
      current(),
      current() === 'player' ? props.history.names : undefined
    )
  );
  const change = (next: PerformanceView) =>
    props.history.controls.onPerformance(next);
  const title = (key: string) =>
    groups().choices.find((choice) => (choice.key ?? choice.label) === key)
      ?.label ?? t`No matching games`;
  const choose = (label: string) => change({ dimension: current(), label });
  return { current, groups, change, title, choose };
}

function Breakdown(props: BreakdownProps): JSX.Element {
  const { current, groups, change, title, choose } = useBreakdown(props);
  return (
    <Topics<Dimension>
      purpose="sections"
      label={t`Compare your results`}
      topics={performanceTopics(props.history.records, current())}
      current={current()}
      choose={(dimension) => change({ dimension })}
    >
      {(dimension) => (
        <>
          <BreakdownDescription dimension={dimension} />
          <Show when={dimension === 'balance' && !props.view.label}>
            <HistoryTurns rows={props.rows} onSelect={props.history.onSelect} />
          </Show>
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
                  run={() => change({ dimension })}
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
                    onSelect={props.history.onSelect}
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
  help: JSX.Element;
  explore: JSX.Element;
  filters: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  const view = () => props.history.controls.performance;
  return (
    <>
      <Section purpose="quickActions">
        {props.help}
        <Show
          when={
            Boolean(view()) ||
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
            run={() =>
              props.history.controls.onPerformance(
                view() ? null : { dimension: 'side' }
              )
            }
          />
        </Show>
        <Show when={!view()}>{props.explore}</Show>
      </Section>
      {props.filters}
      <Show when={view()} fallback={props.children}>
        {(current) => (
          <Breakdown
            history={props.history}
            view={current()}
            rows={props.rows}
            records={props.records}
          />
        )}
      </Show>
    </>
  );
}
