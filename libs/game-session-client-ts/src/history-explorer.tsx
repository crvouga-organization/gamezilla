import { t } from '@lingui/core/macro';
import { collator } from '@pkgs/intl-format-client-ts/intl-format';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';

import { usePositionScan, type Visits } from './history-position-scan';

type PositionLine = {
  line: readonly string[];
  start: number;
  key: string;
  anyMove?: boolean;
};
type ExplorerLine = readonly string[] | PositionLine;
export type HistoryLine = ExplorerLine | null;

export function historyPositionIndex(
  key: ((position: string) => string | undefined) | undefined,
  moves: readonly { before?: string; after: string }[]
) {
  if (!key) return undefined;
  const keys = new Map<number, string | undefined>();
  return (ply: number) => {
    if (keys.has(ply)) return keys.get(ply);
    const position = ply === 0 ? moves[0]?.before : moves[ply - 1]?.after;
    if (!position) return undefined;
    try {
      const value = key(position);
      keys.set(ply, value);
      return value;
    } catch {
      return undefined;
    }
  };
}

function matchingPlies(
  row: GameHistoryRow,
  path: ExplorerLine,
  visits?: Visits
) {
  if (!('key' in path)) {
    const matches = path.every(
      (move, i) => move === (i ? row.notation?.[i - 1] : seatLabel(row))
    );
    return matches ? [Math.max(0, path.length - 1)] : [];
  }
  if (seatLabel(row) !== path.line[0]) return [];
  const starts = path.anyMove
    ? (visits?.get(row) ?? [])
    : row.positionKey?.(path.start) === path.key
      ? [path.start]
      : [];
  const suffix = path.line.slice(path.start + 1);
  return starts
    .filter((ply) =>
      suffix.every((move, i) => row.notation?.[ply + i] === move)
    )
    .map((ply) => ply + suffix.length);
}

export function personalGame(row: GameHistoryRow) {
  return (
    row.outcome !== null &&
    row.outcome !== 'cancelled' &&
    row.outcome !== 'team' &&
    Boolean(row.notation?.length)
  );
}

export type Choice = {
  key?: string;
  label: string;
  count: number;
  won: number;
  lost: number;
  draw: number;
};
function seatLabel(row: GameHistoryRow) {
  return row.side
    ? [row.side, row.variant].filter(Boolean).join(' · ')
    : t`My games`;
}

export function explorePosition(
  rows: readonly GameHistoryRow[],
  id: string,
  ply: number,
  open: (line: HistoryLine) => void
) {
  if (!Number.isSafeInteger(ply) || ply < 0) return undefined;
  const row = rows.find((game) => game.id === id);
  if (!row || !personalGame(row) || !row.notation || ply > row.notation.length)
    return undefined;
  const key = row.positionKey?.(ply);
  if (!key) return undefined;
  const line = [seatLabel(row), ...row.notation.slice(0, ply)];
  return () => open({ line, start: ply, key });
}

export function continuations(
  records: readonly GameHistoryRow[],
  path: ExplorerLine,
  visits?: Visits
) {
  const groups = new Map<string, Choice>();
  const games: GameHistoryRow[] = [];
  for (const row of records) {
    if (
      !personalGame(row) ||
      !row.outcome ||
      row.outcome === 'cancelled' ||
      row.outcome === 'team'
    )
      continue;
    const plies = matchingPlies(row, path, visits);
    const first = plies[0];
    if (first === undefined) continue;
    games.push({ ...row, matchingPly: first });
    const labels = new Set(
      plies.map((ply) =>
        !('key' in path) && !path.length ? seatLabel(row) : row.notation?.[ply]
      )
    );
    for (const label of labels) {
      if (label !== undefined) countResult(groups, label, row.outcome);
    }
  }
  return { games, choices: sortedChoices(groups) };
}

export function countResult(
  groups: Map<string, Choice>,
  label: string,
  outcome: 'won' | 'lost' | 'draw'
) {
  const stats = groups.get(label) ?? {
    label,
    count: 0,
    won: 0,
    lost: 0,
    draw: 0,
  };
  stats.count++;
  stats[outcome]++;
  groups.set(label, stats);
}

export function sortedChoices(groups: Map<string, Choice>) {
  const compare = collator(undefined).compare;
  return [...groups.values()].sort(
    (a, b) => b.count - a.count || compare(a.label, b.label)
  );
}

export function Choices(props: {
  testId?: string;
  choices: readonly Choice[];
  choose: (label: string) => void;
}): JSX.Element {
  return (
    <Collection scope="sequence">
      <For each={props.choices}>
        {(item) => (
          <Entry
            behavior="open"
            title={item.label}
            description={
              <>
                <Plural value={item.won} one="# win" other="# wins" /> ·{' '}
                <Plural value={item.draw} one="# draw" other="# draws" /> ·{' '}
                <Plural value={item.lost} one="# loss" other="# losses" />
              </>
            }
            value={<Plural value={item.count} one="# game" other="# games" />}
            dataSet={{ testid: props.testId ?? 'history-continuation' }}
            run={() => props.choose(item.key ?? item.label)}
          />
        )}
      </For>
    </Collection>
  );
}

function LineSummary(props: {
  line: readonly string[];
  total: number;
}): JSX.Element {
  return (
    <Narrative purpose="metadata" update="event">
      <Show when={props.line.length}>
        {props.line[0]} ·{' '}
        <Show when={props.line.length > 1}>
          {props.line.length > 7 ? '… → ' : ''}
          {props.line.slice(Math.max(1, props.line.length - 6)).join(' → ')} ·{' '}
        </Show>
      </Show>
      <Plural value={props.total} one="# game" other="# games" />
    </Narrative>
  );
}

function useExploration(props: {
  line: ExplorerLine;
  records: readonly GameHistoryRow[];
  change: (line: HistoryLine) => void;
}) {
  const anchor = () => ('key' in props.line ? props.line : undefined);
  const line = () => ('key' in props.line ? props.line.line : props.line);
  const side = createMemo(() => line()[0]);
  const visits = usePositionScan(
    () => (anchor()?.anyMove ? anchor()?.key : undefined),
    () =>
      props.records.filter(
        (row) =>
          row.positionKey && personalGame(row) && seatLabel(row) === side()
      )
  );
  const result = createMemo(() =>
    continuations(props.records, props.line, visits() ?? undefined)
  );
  const expand = createMemo(() => {
    const start = line().length - 1;
    if (anchor() || start < 3) return undefined;
    for (const game of result().games) {
      const key = game.positionKey?.(start);
      if (key) return { key, start, line: line() };
    }
    return undefined;
  });
  function step(next: readonly string[]) {
    const at = anchor();
    props.change(at && next.length > at.start ? { ...at, line: next } : next);
  }
  function back() {
    const at = anchor();
    if (at?.line.length === (at?.start ?? -1) + 1) props.change(at.line);
    else step(line().slice(0, -1));
  }
  return {
    result,
    anchor,
    line,
    expand,
    back,
    step,
    pending: () => visits() === null,
  };
}

function PositionScope(props: {
  anchor: PositionLine | undefined;
  change: (line: HistoryLine) => void;
}) {
  return (
    <Show when={props.anchor}>
      {(position) => (
        <>
          <Narrative purpose="metadata" update="event">
            <Show
              when={position().anyMove}
              fallback={
                <Show
                  when={position().start > 0}
                  fallback={
                    <Trans>
                      Loaded games from this starting position, for this side
                      and format.
                    </Trans>
                  }
                >
                  <Trans>
                    Same position after move {position().start}, in any move
                    order. Only loaded games for this side and format are
                    included.
                  </Trans>
                </Show>
              }
            >
              <Trans>
                All moves in loaded games for this side and format. Repeated
                positions count once per game for each reply. Replays open at
                the first match.
              </Trans>
            </Show>
          </Narrative>
          <Action
            scope="item"
            purpose="support"
            dataSet={{ testid: 'history-position-any-move' }}
            label={
              position().anyMove
                ? position().start
                  ? t`Only move ${position().start}`
                  : t`Starting positions only`
                : t`Find at any move`
            }
            run={() =>
              props.change({ ...position(), anyMove: !position().anyMove })
            }
          />
        </>
      )}
    </Show>
  );
}

function ExplorerNavigation(props: {
  model: ReturnType<typeof useExploration>;
  change: (line: HistoryLine) => void;
}) {
  return (
    <Section purpose="quickActions">
      <Show when={props.model.expand()}>
        {(position) => (
          <Action
            scope="item"
            purpose="support"
            dataSet={{ testid: 'history-explore-position' }}
            label={t`Include other move orders`}
            run={() => props.change(position())}
          />
        )}
      </Show>
      <PositionScope anchor={props.model.anchor()} change={props.change} />
      <Show when={props.model.line().length}>
        <Action
          scope="item"
          purpose="support"
          label={
            props.model.anchor()?.start === props.model.line().length - 1
              ? props.model.line().length === 1
                ? t`All starting positions`
                : t`Exact move order`
              : t`Back one step`
          }
          run={() => props.model.back()}
        />
      </Show>
      <Show when={props.model.line().length > 1}>
        <Action
          scope="item"
          purpose="support"
          label={t`First move`}
          run={() => props.change(props.model.line().slice(0, 1))}
        />
      </Show>
    </Section>
  );
}

type ExplorerProps = {
  line: ExplorerLine;
  change: (line: HistoryLine) => void;
  records: readonly GameHistoryRow[];
  children: (rows: readonly GameHistoryRow[]) => JSX.Element;
};

export function HistoryExplorer(props: ExplorerProps): JSX.Element {
  const model = useExploration(props);
  const { result, line, step } = model;
  return (
    <>
      <Show when={!model.pending()}>
        <LineSummary line={line()} total={result().games.length} />
      </Show>
      <ExplorerNavigation model={model} change={props.change} />
      <Show
        when={!model.pending()}
        fallback={
          <Narrative purpose="metadata" update="event">
            <Trans>Searching loaded positions…</Trans>
          </Narrative>
        }
      >
        <Show
          when={result().choices.length}
          fallback={
            <Show when={result().games.length}>
              <Narrative purpose="metadata">
                <Trans>No further moves in these games.</Trans>
              </Narrative>
            </Show>
          }
        >
          <Narrative purpose="metadata">
            <Show
              when={line().length}
              fallback={
                <Trans>Choose your side to explore moves and results</Trans>
              }
            >
              <Trans>Next moves and your results in matching games</Trans>
            </Show>
          </Narrative>
          <Choices
            choices={result().choices}
            choose={(label) => step([...line(), label])}
          />
        </Show>
        <Show
          when={result().games.length}
          fallback={
            <Narrative purpose="metadata" update="event">
              <Trans>No loaded games match this line and search.</Trans>
            </Narrative>
          }
        >
          <Narrative purpose="metadata">
            <Trans>Open a replay at this point</Trans>
          </Narrative>
        </Show>
        {props.children(result().games)}
      </Show>
    </>
  );
}
