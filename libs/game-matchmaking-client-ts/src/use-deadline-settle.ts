import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { multiplayerDeadlineMs } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import { createTimedValue, useTimers } from '@pkgs/clock-client-ts/solid';
import { type Accessor, createEffect, createMemo, untrack } from 'solid-js';
import {
  multiplayerSettleDue,
  unrecordedLiveResult,
} from './multiplayer-settle-due';
import { useClockResume } from './use-offline-since';

const RETRY_MS = 2000;
const MAX_SETTLE_ROUNDS = 1_000_000;

export function useDeadlineSettle(args: {
  readonly game: Accessor<MultiplayerGame | null>;
  readonly stored: Accessor<MultiplayerGame | null>;
  readonly online: Accessor<boolean>;
  readonly settle: (gameId: string) => Promise<void>;
  readonly refresh: () => Promise<void>;
}): void {
  const timers = useTimers();
  const resume = useClockResume();
  const due = createTimedValue(
    (now) => {
      resume();
      return args.online()
        ? multiplayerSettleDue(args.game(), args.stored(), now)
        : null;
    },
    (value) => {
      const game = args.game();
      if (!args.online() || value !== null || game === null) return null;
      return multiplayerDeadlineMs(game);
    }
  );
  const pending = createMemo(() => (args.online() ? due() : null));
  createEffect(pending, (gameId) => {
    if (gameId === null) return;
    let active = true;
    let wakeRetry: (() => void) | undefined;
    const reconcile = async (): Promise<void> => {
      await args.settle(gameId);
      if (active && unrecordedLiveResult(args.game(), args.stored()) === gameId)
        await args.refresh();
    };
    const retryPending = (): boolean =>
      active && due() === gameId && args.online();
    const waitForRetry = (): Promise<void> =>
      new Promise((resolve) => {
        const timer = timers.setTimeout(() => resolve(), RETRY_MS);
        wakeRetry = () => {
          timers.clearTimeout(timer);
          resolve();
        };
      });
    const settleRounds = async (): Promise<void> => {
      for (let round = 0; round < MAX_SETTLE_ROUNDS; round++) {
        if (round > 0) await waitForRetry();
        if (!active) return;
        await reconcile().catch(() => undefined);
        if (!retryPending()) return;
      }
    };
    void untrack(settleRounds);
    return () => {
      active = false;
      wakeRetry?.();
    };
  });
}
