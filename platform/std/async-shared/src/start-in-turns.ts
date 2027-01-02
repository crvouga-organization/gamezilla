import type { Timers } from '@platform/clock-shared/types';

/** What starting work may take out of one task before the rest waits. */
const TURN_BUDGET_MS = 5;

type Ports = {
  readonly monotonicNow: () => number;
  readonly timers: Pick<Timers, 'setTimeout'>;
};

/**
 * Starts work in the order it is asked for, at once while the task has time
 * left and in later tasks after that. Starting one download is quick, but
 * starting a hundred together holds the screen still.
 */
export function startInTurns({
  monotonicNow,
  timers,
}: Ports): (start: () => void) => void {
  const waiting: (() => void)[] = [];
  let spentMs = 0;
  let turnAsked = false;
  const askForTurn = (): void => {
    if (turnAsked) return;
    turnAsked = true;
    timers.setTimeout(nextTurn, 0);
  };
  const run = (start: () => void): void => {
    askForTurn();
    const startedAt = monotonicNow();
    try {
      start();
    } finally {
      spentMs += monotonicNow() - startedAt;
    }
  };
  function nextTurn(): void {
    turnAsked = false;
    spentMs = 0;
    for (let limit = waiting.length; limit > 0; limit -= 1) {
      if (spentMs >= TURN_BUDGET_MS) return;
      const start = waiting.shift();
      if (start !== undefined) run(start);
    }
  }
  return (start) => {
    if (waiting.length === 0 && spentMs < TURN_BUDGET_MS) run(start);
    else waiting.push(start);
  };
}
