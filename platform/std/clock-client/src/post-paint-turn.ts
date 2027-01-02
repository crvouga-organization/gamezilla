import type { Timers } from '@platform/clock-shared/types';

type PostPaintTurn = {
  claimed: boolean;
  active: number;
};

const postPaintTurns = new WeakMap<object, WeakMap<Timers, PostPaintTurn>>();

function postPaintTurnFor(frame: object, timers: Timers): PostPaintTurn {
  let byTimers = postPaintTurns.get(frame);
  if (byTimers === undefined) {
    byTimers = new WeakMap();
    postPaintTurns.set(frame, byTimers);
  }
  const existing = byTimers.get(timers);
  if (existing !== undefined) return existing;
  const created: PostPaintTurn = { claimed: false, active: 0 };
  byTimers.set(timers, created);
  return created;
}

export function beginPostPaintFrame(frame: object, timers: Timers): void {
  postPaintTurnFor(frame, timers).claimed = false;
}

export function tryClaimPostPaintTurn(frame: object, timers: Timers): boolean {
  const turn = postPaintTurnFor(frame, timers);
  if (turn.claimed) return false;
  turn.claimed = true;
  return true;
}

export function enterPostPaintTurn(frame: object, timers: Timers): () => void {
  const turn = postPaintTurnFor(frame, timers);
  turn.active += 1;
  return () => {
    turn.active = Math.max(0, turn.active - 1);
  };
}

export function isInPostPaintTurn(
  frame: object | undefined,
  timers: Timers | undefined
): boolean {
  if (frame === undefined || timers === undefined) return false;
  return (postPaintTurns.get(frame)?.get(timers)?.active ?? 0) > 0;
}
