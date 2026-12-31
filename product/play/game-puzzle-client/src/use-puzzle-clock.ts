import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { PuzzlePlayStatus } from '@product/game-puzzle-shared/play-attr';
import {
  isPuzzleClockRunning,
  type PuzzleClockStretch,
  puzzleRestingElapsedMs,
  puzzleSpentMs,
  wholeSecondsMs,
} from '@product/game-puzzle-shared/puzzle-clock';
import { useModeVisit } from '@product/spaces-client/use-mode-visit';
import { type Accessor, createMemo, createSignal } from 'solid-js';

const TICK_MS = 250;

type Stretch = PuzzleClockStretch & {
  readonly key: string;
  readonly bank: Map<string, number>;
};

export function usePuzzleClock(args: {
  readonly puzzleId: Accessor<string>;
  readonly status: Accessor<PuzzlePlayStatus | 'loading'>;
  readonly startedAtMs: Accessor<number | null>;
  readonly endedAtMs: Accessor<number | null>;
}): {
  elapsedMs: Accessor<number | null>;
  running: Accessor<boolean>;
} {
  const clock = useClock();
  const timers = useTimers();
  const { spent } = useModeVisit();
  const key = createMemo(
    () => `${args.puzzleId()}@${args.startedAtMs() ?? ''}`
  );
  const running = createMemo(
    () =>
      isPuzzleClockRunning(args.status()) &&
      args.startedAtMs() !== null &&
      args.endedAtMs() === null
  );
  const [nowMs, setNowMs] = createSignal(clock.now());
  const [stretch, setStretch] = createSignal<Stretch | null>(null);
  createSteadyEffect(
    () => (running() ? { key: key(), bank: spent() } : null),
    (ticking) => {
      if (ticking === null) return;
      const begun: Stretch = {
        ...ticking,
        bankedMs: ticking.bank.get(ticking.key) ?? 0,
        sinceMs: clock.now(),
      };
      ticking.bank.set(ticking.key, begun.bankedMs);
      setNowMs(begun.sinceMs);
      setStretch(begun);
      const handle = timers.setInterval(() => {
        const now = clock.now();
        ticking.bank.set(ticking.key, puzzleSpentMs(begun, now));
        setNowMs(now);
      }, TICK_MS);
      return () => timers.clearInterval(handle);
    }
  );
  return {
    elapsedMs: createMemo(() => {
      const current = stretch();
      const elapsed =
        running() && current?.key === key() && current.bank === spent()
          ? puzzleSpentMs(current, nowMs())
          : puzzleRestingElapsedMs({
              spentMs: spent().get(key()),
              startedAtMs: args.startedAtMs(),
              endedAtMs: args.endedAtMs(),
            });
      return elapsed === null ? null : wholeSecondsMs(elapsed);
    }),
    running,
  };
}
