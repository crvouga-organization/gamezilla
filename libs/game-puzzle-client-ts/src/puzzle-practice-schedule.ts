import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

const INTERVAL_DAYS = [1, 3, 7] as const;
const DAY_MS = 86_400_000;

export type PracticeRetry = {
  readonly entry: PuzzleGameLogEntry;
  readonly step: number;
  readonly due: number;
};

export type PracticeQueue = {
  readonly due: readonly PuzzleGameLogEntry[];
  readonly next: number | null;
};

export function nextRetry(
  entry: PuzzleGameLogEntry,
  previous: { practiced: string | null; retry?: PracticeRetry | null },
  now: number
): PracticeRetry | null {
  const same = previous.practiced === entry.at;
  if (same && !previous.retry) return null;
  if (same && previous.retry && now < previous.retry.due) return previous.retry;
  const step = same && previous.retry ? previous.retry.step + 1 : 0;
  const days = INTERVAL_DAYS[step];
  return days === undefined
    ? null
    : { entry: { ...entry }, step, due: now + days * DAY_MS };
}

export function usePracticeQueue(
  log: Accessor<readonly PuzzleGameLogEntry[]>,
  retries: Accessor<ReadonlyMap<string, PracticeRetry>>
) {
  const clock = useClock();
  const timers = useTimers();
  const [tick, setTick] = createSignal(0);
  const upcoming = createMemo(() => {
    const pending = new Map(retries());
    for (const entry of log()) {
      const retry = pending.get(entry.puzzleId);
      if (retry && entry.at > retry.entry.at) pending.delete(entry.puzzleId);
    }
    return [...pending.values()].sort((a, b) => a.due - b.due);
  });
  const queue = createMemo((): PracticeQueue => {
    tick();
    const now = clock.now();
    const due: PuzzleGameLogEntry[] = [];
    for (const retry of upcoming()) {
      if (retry.due > now) return { due, next: retry.due };
      due.push(retry.entry);
    }
    return { due, next: null };
  });
  createEffect(queue, ({ next }) => {
    if (next === null) return;
    const handle = timers.setTimeout(
      () => setTick((n) => n + 1),
      Math.min(7 * DAY_MS, Math.max(0, next - clock.now()))
    );
    return () => timers.clearTimeout(handle);
  });
  return queue;
}
