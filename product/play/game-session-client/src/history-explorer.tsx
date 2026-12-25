import { t } from '@lingui/core/macro';
import { collator } from '@platform/intl-format-client/intl-format';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { RecordList } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
import {
  type Choice,
  countResult,
  matchReplies,
  type PlayedLine,
} from './history-continuations';
import {
  LOCAL_BATCH,
  usePositionScan,
  type Visits,
} from './history-position-scan';

export { type Choice, countResult } from './history-continuations';
export { historyPositionIndex } from './history-position-scan';

type PositionLine = {
  line: readonly string[];
  start: number;
  key: string;
  anyMove?: boolean;
};
type ExplorerLine = readonly string[] | PositionLine;
export type HistoryLine = ExplorerLine | null;

export function personalGame(
  row: GameHistoryRow
): row is GameHistoryRow & PlayedLine {
  return (
    row.outcome !== null &&
    row.outcome !== 'cancelled' &&
    row.outcome !== 'team' &&
    Boolean(row.notation?.length)
  );
}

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
  if (!row || !personalGame(row) || ply > row.notation.length) return undefined;
  const key = row.positionKey?.(ply);
  if (!key) return undefined;
  const line = [seatLabel(row), ...row.notation.slice(0, ply)];
  return () => open({ line, start: ply, key });
}

function startingPlies(
  row: GameHistoryRow,
  anchor: PositionLine | undefined,
  visits?: Visits
) {
  if (!anchor) return [0];
  if (anchor.anyMove) return visits?.get(row) ?? [];
  return row.positionKey?.(anchor.start) === anchor.key ? [anchor.start] : [];
}

export function continuations(
  records: readonly GameHistoryRow[],
  path: ExplorerLine,
  visits?: Visits
) {
  const anchor = 'key' in path ? path : undefined;
  const line = 'key' in path ? path.line : path;
  const suffix = line.slice((anchor?.start ?? 0) + 1);
  const groups = new Map<string, Choice>();
  const games: GameHistoryRow[] = [];
  for (const row of records) {
    if (!personalGame(row)) continue;
    const seat = seatLabel(row);
    if (!line.length) {
      countResult(groups, seat, row.outcome);
      games.push({ ...row, matchingPly: 0 });
      continue;
    }
    if (line[0] !== seat) continue;
    const starts = startingPlies(row, anchor, visits);
    const first = matchReplies(groups, row, starts, suffix);
    if (first !== null) games.push({ ...row, matchingPly: first });
  }
  return { games, choices: sortedChoices(groups) };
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
    <RecordList
      items={props.choices}
      identify={(choice) => choice.key ?? choice.label}
    >
      {(item) => (
        <Entry
          behavior="open"
          title={item().label}
          description={
            <>
              <Plural value={item().won} one="# win" other="# wins" /> ·{' '}
              <Plural value={item().draw} one="# draw" other="# draws" /> ·{' '}
              <Plural value={item().lost} one="# loss" other="# losses" />
            </>
          }
          value={<Plural value={item().count} one="# game" other="# games" />}
          dataSet={{ testid: props.testId ?? 'history-continuation' }}
          run={() => props.choose(item().key ?? item().label)}
        />
      )}
    </RecordList>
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

function forSeat(rows: readonly GameHistoryRow[], seat: string | undefined) {
  return rows.filter(
    (row): row is GameHistoryRow & PlayedLine =>
      personalGame(row) && seatLabel(row) === seat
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
  const candidates = createMemo(() => forSeat(props.records, side()));
  const scan = usePositionScan(() => {
    const at = anchor();
    if (!at && (!line().length || props.records.length <= LOCAL_BATCH)) return;
    return {
      rows: at ? candidates().filter((row) => row.positionKey) : candidates(),
      query: {
        key: at?.key ?? null,
        start: at?.anyMove ? null : (at?.start ?? 0),
        suffix: line().slice((at?.start ?? 0) + 1),
      },
    };
  });
  const result = createMemo(() => {
    const page = scan();
    if (page === undefined) return continuations(props.records, line());
    if (page === null) return { games: [], choices: [] };
    return { games: page.games, choices: sortedChoices(page.groups) };
  });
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
  return {
    result,
    anchor,
    line,
    expand,
    back,
    step,
    pending: () => scan() === null,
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
  const { line, expand, anchor, back } = props.model;
  return (
    <Section purpose="quickActions">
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
      <PositionScope anchor={anchor()} change={props.change} />
      <Show when={line().length}>
        <Action
          scope="item"
          purpose="support"
          label={
            anchor()?.start === line().length - 1
              ? line().length === 1
                ? t`All starting positions`
                : t`Exact move order`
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
      </Show>
    </>
  );
}
