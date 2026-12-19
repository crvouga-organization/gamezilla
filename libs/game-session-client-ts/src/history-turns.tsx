import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { personalGame } from './history-explorer';
import { clockText, replayTime } from './replay-time';
import type { GameHistoryRecord } from './use-game-records';

export function longestOwnTurn(
  record: GameHistoryRecord,
  side: GameSide | undefined
) {
  if (!side || record.hadStandIn || !record.turnTimes) return;
  let best: GameHistoryRow['turnUse'];
  for (const [index, reading] of record.turnTimes.entries()) {
    if (reading?.side !== side || reading.spentMs <= (best?.spentMs ?? 0))
      continue;
    if (replayTime(record, index))
      best = { ply: index + 1, spentMs: reading.spentMs };
  }
  return best;
}

function ranked(rows: readonly GameHistoryRow[]) {
  const turns = rows.flatMap((row) => {
    const turn = row.turnUse;
    if (
      !turn ||
      !personalGame(row) ||
      !Number.isFinite(turn.spentMs) ||
      turn.spentMs <= 0
    )
      return [];
    const move = row.notation?.[turn.ply - 1];
    return move ? [{ ...turn, move, row }] : [];
  });
  return turns.sort((a, b) => b.spentMs - a.spentMs);
}

export function HistoryTurns(props: {
  rows: readonly GameHistoryRow[];
  onSelect: GameHistoryScreenViewProps['onSelect'];
}) {
  const [open, setOpen] = createSignal(false);
  const turns = createMemo(() => ranked(props.rows));
  return (
    <Show when={turns().length}>
      <Action
        label={
          open() ? (
            <Trans>Hide longest turns</Trans>
          ) : (
            <Trans>Your longest turns</Trans>
          )
        }
        purpose="alternative"
        expanded={open()}
        run={() => setOpen(!open())}
        dataSet={{ testid: 'history-longest-turns' }}
      />
      <Show when={open()}>
        <Section purpose="sequence">
          <Narrative purpose="metadata">
            <Plural
              value={turns().length}
              one="One game with recorded thinking time."
              other="# games with recorded thinking time."
            />{' '}
            <Trans>
              Up to five games from this selection, one turn per game. Select a
              move to review it.
            </Trans>
          </Narrative>
          <For each={turns().slice(0, 5)}>
            {(turn, index) => (
              <Action
                purpose="alternative"
                run={() => props.onSelect(turn.row.id, turn.ply)}
                label={
                  <>
                    {turn.row.clock ? turn.row.clock + ' · ' : ''}
                    <Trans>
                      Move {turn.ply} · {turn.move} · Spent{' '}
                      {clockText(turn.spentMs, true)}
                    </Trans>
                  </>
                }
                dataSet={{ testid: 'history-turn-' + (index() + 1) }}
              />
            )}
          </For>
        </Section>
      </Show>
    </Show>
  );
}
