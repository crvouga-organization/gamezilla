import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { Accessor } from 'solid-js';

const ROUNDS_AFTER_MS = [
  0,
  10_000,
  20_000,
  40_000,
  80_000,
  ...Array.from({ length: 10 }, () => 120_000),
];
const HOST_ANSWERS_WITHIN_MS = 3_000;

function ringTimes(): readonly number[] {
  const times: number[] = [];
  let atMs = 0;
  for (const waitMs of ROUNDS_AFTER_MS) {
    atMs += waitMs;
    times.push(atMs);
    atMs += HOST_ANSWERS_WITHIN_MS;
  }
  return times;
}

const RINGS_AT_MS = ringTimes();

export type Visit = {
  readonly ring: () => void;
  readonly look: () => void;
};

export function useLookAgain(missing: Accessor<boolean>, visit: Visit): void {
  const timers = useTimers();
  const lifecycle = useOptionalClientEnv()?.lifecycle;

  const visitRepeatedly = (): (() => void) => {
    const planned = RINGS_AT_MS.flatMap((atMs) => [
      timers.setTimeout(visit.ring, atMs),
      timers.setTimeout(visit.look, atMs + HOST_ANSWERS_WITHIN_MS),
    ]);
    return () => {
      for (const timer of planned) timers.clearTimeout(timer);
    };
  };

  createSteadyEffect(missing, (isMissing) => {
    if (!isMissing) return;
    let stopVisiting = visitRepeatedly();
    const stopWatching = lifecycle?.subscribe((event) => {
      if (event !== 'foreground') return;
      stopVisiting();
      stopVisiting = visitRepeatedly();
    });
    return () => {
      stopWatching?.();
      stopVisiting();
    };
  });
}
