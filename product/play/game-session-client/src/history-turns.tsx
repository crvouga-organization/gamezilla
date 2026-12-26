import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import {
  HistoryTimeTrends,
  hasRecordedTurns,
  rankedTurns,
} from './history-time-trends';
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

type HistoryTurnsProps = {
  rows: readonly GameHistoryRow[];
  onSelect: GameHistoryScreenViewProps['onSelect'];
};

export function HistoryTurns(props: HistoryTurnsProps) {
  const [open, setOpen] = createSignal(false);
  const turns = createMemo(() => (open() ? rankedTurns(props.rows) : []));
  return (
    <Show when={open() ? turns().length > 0 : hasRecordedTurns(props.rows)}>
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
          <HistoryTimeTrends
            rows={props.rows}
            ranked={turns()}
            onSelect={props.onSelect}
          />
        </Section>
      </Show>
    </Show>
  );
}
