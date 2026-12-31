import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { mergeProps } from '@solidjs/web';
import { type Accessor, createMemo, createSignal } from 'solid-js';
export type Confirmation = 'slow' | 'always' | 'never';

const CLASSICAL_SECONDS = 25 * 60;
const EXPECTED_MOVES = 40;

export function shouldConfirmMove(
  preference: Confirmation,
  clock: string | undefined,
  cadence: 'daily' | 'live'
): boolean {
  if (preference !== 'slow') return preference === 'always';
  if (cadence === 'daily') return true;
  const [minutes, increment] = clock?.split('+').map(Number) ?? [];
  return (
    minutes !== undefined &&
    increment !== undefined &&
    minutes * 60 + increment * EXPECTED_MOVES >= CLASSICAL_SECONDS
  );
}

export function createMoveConfirmation(
  turn: Accessor<string | null>,
  send: (action: string) => void,
  restore?: () => void
) {
  const [pending, setPending] = createSignal<string | null>(null);
  let draft: { turn: string; action: string } | null = null;
  const cancel = () => {
    if (!draft) return;
    draft = null;
    setPending(null);
    restore?.();
  };
  createSteadyEffect(turn, (current) => {
    if (draft && draft.turn !== current) cancel();
  });
  return {
    pending,
    cancel,
    preview(action: string) {
      const current = turn();
      if (current === null || draft) return;
      draft = { turn: current, action };
      setPending(action);
    },
    confirm() {
      if (!draft || draft.turn !== turn()) return;
      const { action } = draft;
      draft = null;
      setPending(null);
      send(action);
    },
  };
}

type BoardClock = {
  id: Accessor<string | undefined>;
  daily: Accessor<boolean>;
  expired: Accessor<boolean>;
  control: Accessor<string | undefined>;
};

export function reviewBoardMoves(
  props: GameBoardProps,
  preference: Accessor<Confirmation>,
  clock: BoardClock
) {
  const [resets, reset] = createSignal(0);
  const turn = createMemo(() => {
    if (
      !props.interactive ||
      props.onBrowse ||
      props.finalPosition ||
      clock.expired()
    )
      return null;
    return JSON.stringify([
      clock.id(),
      props.position,
      props.syncKey,
      props.livePlayer,
    ]);
  });
  const move = createMoveConfirmation(
    turn,
    (action) => props.onAction(action),
    () => reset((n) => n + 1)
  );
  const choose = (action: string) => {
    if (turn() === null || move.pending()) return;
    if (
      shouldConfirmMove(
        preference(),
        clock.control(),
        clock.daily() ? 'daily' : 'live'
      )
    )
      move.preview(action);
    else props.onAction(action);
  };

  const board = mergeProps(props, {
    get interactive() {
      return turn() !== null && !move.pending();
    },
    get livePlayer() {
      return move.pending() ? null : props.livePlayer;
    },
    get syncKey() {
      return props.syncKey + resets();
    },
    onAction: choose,
  });
  return { board, ...move };
}
