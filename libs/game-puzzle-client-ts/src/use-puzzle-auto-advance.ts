import { puzzleAutoAdvanceDelayMs } from '@libs/game-puzzle-shared-ts/feed-config';
import type { SolveStatus } from '@libs/game-puzzle-shared-ts/solve-status';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { useCompanionBusy } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';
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
  createEffect(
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
        if (now.delay === 0 || remaining === 0 || !busy()) {
          args.onNext();
          return;
        }
        setWaiting(true);
        handle = timers.setTimeout(() => {
          if (!untrack(waiting)) return;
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
  createEffect(
    () => waiting() && !busy() && args.canDrive() && args.status() === 'solved',
    (done) => {
      if (!done) return;
      setWaiting(false);
      args.onNext();
    }
  );
}
