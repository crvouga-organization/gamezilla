import { t } from '@lingui/core/macro';
import { collator } from '@pkgs/intl-format-client-ts/intl-format';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';

type PositionLine = { line: readonly string[]; start: number; key: string };
type ExplorerLine = readonly string[] | PositionLine;
export type HistoryLine = ExplorerLine | null;

export function historyPositionIndex(
  key: ((position: string) => string | undefined) | undefined,
  moves: readonly { after: string }[]
) {
  if (!key) return undefined;
  const keys = new Map<number, string | undefined>();
  return (ply: number) => {
    if (keys.has(ply)) return keys.get(ply);
    const position = moves[ply - 1]?.after;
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

function matchesLine(
  row: GameHistoryRow,
  path: ExplorerLine,
  at: (i: number) => string | undefined
) {
  if (!('key' in path)) return path.every((move, i) => move === at(i));
  return (
    at(0) === path.line[0] &&
    row.positionKey?.(path.start) === path.key &&
    path.line.every((move, i) => i <= path.start || move === at(i))
  );
}

export function personalGame(row: GameHistoryRow) {
  return (
    row.outcome !== null &&
    row.outcome !== 'cancelled' &&
    Boolean(row.notation?.length)
  );
}

export type Choice = {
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
  if (ply < 1) return undefined;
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
  path: ExplorerLine
) {
  const line = 'key' in path ? path.line : path;
  const groups = new Map<string, Choice>();
  const games: GameHistoryRow[] = [];
  const ply = Math.max(0, line.length - 1);
  for (const row of records) {
    if (!personalGame(row) || !row.outcome || row.outcome === 'cancelled')
      continue;
    const at = (i: number) =>
      i === 0 ? seatLabel(row) : row.notation?.[i - 1];
    if (!matchesLine(row, path, at)) continue;
    games.push({ ...row, matchingPly: ply });
    const label = at(line.length);
    if (label === undefined) continue;
    countResult(groups, label, row.outcome);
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
            run={() => props.choose(item.label)}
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
  const result = createMemo(() => continuations(props.records, props.line));
  const anchor = () => ('key' in props.line ? props.line : undefined);
  const line = () => ('key' in props.line ? props.line.line : props.line);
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
    if (at && at.line.length === at.start + 1) props.change(at.line);
    else step(line().slice(0, -1));
  }
  return { result, anchor, line, expand, back, step };
}

function ExplorerNavigation(props: {
  model: ReturnType<typeof useExploration>;
  change: (line: HistoryLine) => void;
}) {
  const { line, expand, anchor, back } = props.model;
  return (
    <>
      <Show when={expand()}>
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
      <Show when={anchor()}>
        {(position) => (
          <Narrative purpose="metadata" update="event">
            <Trans>
              Same position after move {position().start}, in any move order.
              Only loaded games for this side and format are included.
            </Trans>
          </Narrative>
        )}
      </Show>
      <Show when={line().length}>
        <Action
          scope="item"
          purpose="support"
          label={
            anchor()?.start === line().length - 1
              ? t`Exact move order`
              : t`Back one step`
          }
          run={back}
        />
      </Show>
      <Show when={line().length > 1}>
        <Action
          scope="item"
          purpose="support"
          label={t`First move`}
          run={() => props.change(line().slice(0, 1))}
        />
      </Show>
    </>
  );
}

export function HistoryExplorer(props: {
  line: ExplorerLine;
  change: (line: HistoryLine) => void;
  records: readonly GameHistoryRow[];
  children: (rows: readonly GameHistoryRow[]) => JSX.Element;
}): JSX.Element {
  const model = useExploration(props);
  const { result, line, step } = model;
  return (
    <>
      <LineSummary line={line()} total={result().games.length} />
      <ExplorerNavigation model={model} change={props.change} />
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
          {line().length ? (
            <Trans>Next moves and your results in matching games</Trans>
          ) : (
            <Trans>Choose your side to explore moves and results</Trans>
          )}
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
    </>
  );
}
