import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { GameReplayMove } from './game-replay-screen-view';
import type { GameHistoryRecord } from './use-game-records';

type Reading = {
  readonly side: GameSide;
  readonly remainingMs: number;
  readonly spentMs: number;
};
export type MoveTime = Reading & { readonly sideLabel: string };

function valid(ms: number) {
  return ms >= 0 && Number.isSafeInteger(Math.ceil(ms));
}

function hasMoveClock(record: GameHistoryRecord) {
  const control = record.timeControl;
  return (
    !record.untimed &&
    record.result !== 'aborted' &&
    !!control &&
    valid(control.minutes) &&
    control.minutes > 0 &&
    control.daysPerMove === 0
  );
}

function alignedAction(record: GameHistoryRecord, index: number) {
  const action = record.moves[index]?.action;
  if (!action || (record.matched && !record.actions)) return true;
  return record.actions?.[index] === action;
}

export function replayTime(
  record: GameHistoryRecord,
  index: number
): Reading | undefined {
  const times = record.turnTimes;
  const time = times?.[index];
  if (!time || !hasMoveClock(record)) return;
  if (
    times.length !== record.moves.length ||
    !record.participants.some((seat) => seat.side === time.side)
  )
    return;
  if (!valid(time.spentMs) || !valid(time.remainingMs)) return;
  return alignedAction(record, index) ? time : undefined;
}

export function clockText(value: number, precise = false) {
  const ms = Math.ceil(value);
  const minutes = Math.floor(ms / 60_000);
  const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const digits = String(ms % 1000).padStart(3, '0');
  const fraction = precise ? digits : digits.replace(/0+$/, '');
  return String(minutes) + ':' + seconds + (fraction ? '.' + fraction : '');
}

export function longestTurns(moves: readonly GameReplayMove[]) {
  const best = new Map<GameSide, { ply: number; time: MoveTime }>();
  for (const [index, move] of moves.entries()) {
    const time = move.time;
    if (!time || time.spentMs === 0) continue;
    const longest = best.get(time.side);
    if (!longest || time.spentMs > longest.time.spentMs)
      best.set(time.side, { ply: index + 1, time });
  }
  return [...best.values()].sort((a, b) => b.time.spentMs - a.time.spentMs);
}

/** Beside a replay's steps, on its last move: each player's slowest turn, to jump to. */
export function LongestTurns(props: {
  moves: readonly GameReplayMove[];
  ply: number;
  seek: (ply: number) => void;
}) {
  const [open, setOpen] = createSignal(false);
  const turns = createMemo(() => longestTurns(props.moves));
  return (
    <Show when={props.ply === props.moves.length && turns().length > 0}>
      <Action
        purpose="alternative"
        label={<Trans>Longest turns</Trans>}
        opens="dialog"
        run={() => setOpen(true)}
        dataSet={{ testid: 'game-history-longest' }}
      />
      <Surface
        purpose="decision"
        title={<Trans>Longest turns</Trans>}
        visible={open()}
        onClose={() => setOpen(false)}
        closeDataSet={{ testid: 'game-history-longest-close' }}
      >
        <Section purpose="workflow">
          <Narrative purpose="metadata">
            <Trans>
              Most clock time used by each player on a recorded turn. Jump to
              the move to review it.
            </Trans>
          </Narrative>
          <For each={turns()}>
            {({ ply, time }) => (
              <Action
                purpose="alternative"
                label={
                  <Trans>
                    {time.sideLabel} · Move {ply} ·{' '}
                    {clockText(time.spentMs, true)}
                  </Trans>
                }
                run={() => {
                  setOpen(false);
                  props.seek(ply);
                }}
                dataSet={{ testid: 'game-history-longest-' + time.side }}
              />
            )}
          </For>
        </Section>
      </Surface>
    </Show>
  );
}

export function ReplayTime(props: {
  moves: readonly GameReplayMove[];
  ply: number;
}) {
  const current = () => props.moves[props.ply - 1]?.time;
  return (
    <Show when={current()}>
      {(time) => (
        <Narrative purpose="metadata" testId="game-history-move-clock">
          <Trans>
            {time().sideLabel} · Spent {clockText(time().spentMs, true)} · After
            move {clockText(time().remainingMs, true)}
          </Trans>
        </Narrative>
      )}
    </Show>
  );
}
