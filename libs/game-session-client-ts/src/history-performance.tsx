import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Topics } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import {
  type Choice,
  Choices,
  countResult,
  sortedChoices,
} from './history-explorer';

type Dimension = 'format' | 'side' | 'clock' | 'opponent' | 'ending';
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

function group(row: GameHistoryRow, dimension: Dimension) {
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
  dimension: Dimension
) {
  const groups = new Map<string, Choice>();
  const games = new Map<string, GameHistoryRow[]>();
  for (const row of rows) {
    if (!row.outcome || row.outcome === 'cancelled') continue;
    const label = group(row, dimension);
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
      {props.dimension === 'opponent' ? (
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

function Breakdown(props: {
  rows: readonly GameHistoryRow[];
  historyHasFormats: boolean;
  view: NonNullable<PerformanceView>;
  change: (next: PerformanceView) => void;
  records: (rows: readonly GameHistoryRow[]) => JSX.Element;
}): JSX.Element {
  const groups = createMemo(() =>
    performanceGroups(props.rows, props.view.dimension)
  );
  const choose = (label: string) =>
    props.change({ dimension: props.view.dimension, label });
  return (
    <Topics<Dimension>
      purpose="sections"
      label={t`Compare your results`}
      topics={[
        { value: 'side', label: t`Side` },
        ...(props.historyHasFormats
          ? [{ value: 'format' as const, label: t`Format` }]
          : []),
        { value: 'clock', label: t`Clock` },
        { value: 'opponent', label: t`Opponent` },
        { value: 'ending', label: t`Ending` },
      ]}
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
                  {label()} · {groups().games.get(label())?.length ?? 0}
                </Narrative>
                {props.records(groups().games.get(label()) ?? [])}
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
      <Show
        when={
          view() ||
          props.rows.some((r) => r.outcome && r.outcome !== 'cancelled')
        }
      >
        <Action
          purpose="support"
          scope="item"
          label={view() ? t`Close breakdown` : t`Compare results`}
          run={() => change(view() ? null : { dimension: 'side' })}
        />
      </Show>
      <Show when={view()} fallback={props.children}>
        {(current) => (
          <Breakdown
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
