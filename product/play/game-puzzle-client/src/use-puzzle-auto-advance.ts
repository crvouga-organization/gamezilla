import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useCompanionBusy } from '@platform/ui-semantic-client/semantic-surface';
import { puzzleAutoAdvanceDelayMs } from '@product/game-puzzle-shared/puzzle-feed-config';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import { type Accessor, createSignal } from 'solid-js';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';

const MAX_HANDOFF_MS = 5000;

type AdvanceOptions = {
  status: Accessor<SolveStatus>;
  canDrive: Accessor<boolean>;
  onNext: () => void;
};

export function usePuzzleAutoAdvance(args: AdvanceOptions): void {
  const [config] = usePuzzleFeedConfig();
  useAdvanceTimer(
    args,
    () => puzzleAutoAdvanceDelayMs(config().autoAdvance),
    useCompanionBusy()
  );
}

export function useAdvanceTimer(
  args: AdvanceOptions,
  delay: Accessor<number | null>,
  busy: Accessor<boolean>
): void {
  const timers = useTimers();
  const [waiting, setWaiting] = createSignal(false);
  createSteadyEffect(
    () => ({
      status: args.status(),
      canDrive: args.canDrive(),
      delay: delay(),
    }),
    (now, before) => {
      if (
        !now.canDrive ||
        now.status !== 'solved' ||
        before?.status !== 'solving' ||
        now.delay === null
      )
        return;
      const remaining = Math.max(0, MAX_HANDOFF_MS - now.delay);
      let handle = timers.setTimeout(() => {
        if (now.delay === 0 || remaining === 0 || !busy()) return args.onNext();
        setWaiting(true);
        handle = timers.setTimeout(() => {
          if (!waiting()) return;
          setWaiting(false);
          args.onNext();
        }, remaining);
      }, now.delay);
      return () => {
        timers.clearTimeout(handle);
        setWaiting(false);
      };
    }
  );
  createSteadyEffect(
    () => waiting() && !busy() && args.canDrive() && args.status() === 'solved',
    (done) => {
      if (!done) return;
      setWaiting(false);
      args.onNext();
    }
  );
}
