import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { createMemo, For, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { personalGame } from './history-explorer';
import { clockText } from './replay-time';

function recordedTurn(row: GameHistoryRow) {
  const turn = row.turnUse;
  if (
    !turn ||
    !personalGame(row) ||
    !Number.isFinite(turn.spentMs) ||
    turn.spentMs <= 0
  )
    return undefined;
  const move = row.notation[turn.ply - 1];
  return move ? { ...turn, move, row } : undefined;
}

export function hasRecordedTurns(rows: readonly GameHistoryRow[]) {
  return rows.some(recordedTurn);
}

export function rankedTurns(rows: readonly GameHistoryRow[]) {
  const turns: NonNullable<ReturnType<typeof recordedTurn>>[] = [];
  for (const row of rows) {
    const turn = recordedTurn(row);
    if (turn) turns.push(turn);
  }
  return turns.sort((a, b) => b.spentMs - a.spentMs);
}

type DatedTurn = ReturnType<typeof rankedTurns>[number] & { at: number };

function windowOfFive(group: DatedTurn[], offset: number) {
  const ordered = group
    .slice(offset, offset + 5)
    .sort((a, b) => b.spentMs - a.spentMs);
  const longest = ordered[0];
  const median = ordered[2];
  if (longest && median && ordered.length === 5)
    return { longest, median: median.spentMs };
  return undefined;
}

function keepLatest(group: DatedTurn[], turn: DatedTurn) {
  const before = group.findIndex((other) => other.at < turn.at);
  if (before >= 0) group.splice(before, 0, turn);
  else if (group.length < 10) group.push(turn);
  if (group.length > 10) group.pop();
}

function trends(turns: ReturnType<typeof rankedTurns>) {
  const groups = new Map<string, DatedTurn[]>();
  for (const turn of turns) {
    const { endedAt, clock, variant } = turn.row;
    if (!clock || !endedAt) continue;
    const at = Date.parse(endedAt);
    if (!Number.isFinite(at)) continue;
    const key = JSON.stringify([clock, variant]);
    const group = groups.get(key) ?? [];
    if (!group.length) groups.set(key, group);
    keepLatest(group, { ...turn, at });
  }
  return [...groups.values()].flatMap((group) => {
    if (group.length < 10) return [];
    const recent = windowOfFive(group, 0);
    const prior = windowOfFive(group, 5);
    if (!recent || !prior) return [];
    const { clock, variant } = recent.longest.row;
    const label = [variant, clock].filter(Boolean).join(' · ');
    return [{ label, recent, prior }];
  });
}

export function HistoryTimeTrends(props: {
  rows: readonly GameHistoryRow[];
  ranked?: ReturnType<typeof rankedTurns>;
  onSelect: GameHistoryScreenViewProps['onSelect'];
}) {
  const groups = createMemo(() =>
    trends(props.ranked ?? rankedTurns(props.rows))
  );
  return (
    <Show when={groups().length}>
      <Narrative purpose="metadata">
        <Trans>
          Median of your longest turn in each game. Compare the latest five
          dated games with the five before them for the same rules and clock.
        </Trans>
      </Narrative>
      <For each={groups()}>
        {(group, index) => {
          const turn = group.recent.longest;
          const latest = clockText(group.recent.median, true);
          const previous = clockText(group.prior.median, true);
          return (
            <Action
              purpose="alternative"
              label={
                <>
                  {group.label} ·{' '}
                  <Trans>
                    Latest five {latest} · Previous five {previous}. Review the
                    longest recent turn at move {turn.ply}, {turn.move}.
                  </Trans>
                </>
              }
              run={() => props.onSelect(turn.row.id, turn.ply)}
              dataSet={{ testid: 'history-trend-' + (index() + 1) }}
            />
          );
        }}
      </For>
    </Show>
  );
}
