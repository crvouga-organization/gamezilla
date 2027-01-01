import {
  useOptionalVisibilityPort,
  useTimers,
  type VisibilityPort,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { stayedPeople } from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerDeadlineMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerPeople } from '@product/game-matchmaking-shared/multiplayer-roster';
import { createServerTimedValue } from '@product/game-session-client/server-time';
import { type Accessor, createMemo, untrack } from 'solid-js';
import { multiplayerSettleDue } from './multiplayer-settle-due';
import { useClockResume } from './use-offline-since';

export const SETTLE_RETRY_BASE_MS = 2000;
export const SETTLE_RETRY_MAX_MS = 30_000;
export const MAX_SETTLE_ROUNDS = 12;
export const RESIGNATION_SYNC_DELAY_MS = 500;
export const SECONDARY_SETTLE_DELAY_MS = 1_500;

export function settleLeadDelayMs(
  game: MultiplayerGame | null,
  myId: string
): number {
  if (game === null || myId.length === 0) return 0;
  const active = stayedPeople(game);
  const seats = active.length > 0 ? active : multiplayerPeople(game);
  const index = seats.indexOf(myId);
  if (index > 0) return SECONDARY_SETTLE_DELAY_MS * index;
  return game.outcome !== 'ongoing' && game.reason === 'resignation'
    ? RESIGNATION_SYNC_DELAY_MS
    : 0;
}

export function settleRetryDelayMs(round: number): number {
  if (round <= 0) return 0;
  return Math.min(SETTLE_RETRY_BASE_MS * 2 ** (round - 1), SETTLE_RETRY_MAX_MS);
}

function waitWhileHidden(
  visibility: VisibilityPort | undefined,
  setWake: (wake: (() => void) | undefined) => void
): Promise<void> {
  if (visibility === undefined || visibility.isVisible()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const unsubscribe = visibility.subscribe(() => {
      if (!visibility.isVisible()) return;
      unsubscribe();
      setWake(undefined);
      resolve();
    });
    setWake(() => {
      unsubscribe();
      setWake(undefined);
      resolve();
    });
  });
}

function waitForSettleRetry(args: {
  readonly delayMs: number;
  readonly timers: Timers;
  readonly visibility: VisibilityPort | undefined;
  readonly setWake: (wake: (() => void) | undefined) => void;
}): Promise<void> {
  const { delayMs, timers, visibility, setWake } = args;
  return new Promise((resolve) => {
    let timer: unknown;
    let done = false;
    let unsubscribe: (() => void) | undefined;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (timer !== undefined) {
        timers.clearTimeout(timer);
        timer = undefined;
      }
      unsubscribe?.();
      unsubscribe = undefined;
      setWake(undefined);
      resolve();
    };
    if (visibility !== undefined) {
      unsubscribe = visibility.subscribe(() => {
        if (!visibility.isVisible()) {
          if (timer !== undefined) {
            timers.clearTimeout(timer);
            timer = undefined;
          }
          return;
        }
        if (timer === undefined) finish();
      });
    }
    if (visibility === undefined || visibility.isVisible()) {
      timer = timers.setTimeout(finish, delayMs);
    }
    setWake(finish);
  });
}

async function runSettleRounds(args: {
  readonly timers: Timers;
  readonly visibility: VisibilityPort | undefined;
  readonly initialDelayMs: number;
  readonly isActive: () => boolean;
  readonly isPending: () => boolean;
  readonly reconcile: () => Promise<void>;
  readonly setWake: (wake: (() => void) | undefined) => void;
}): Promise<void> {
  for (let round = 0; round < MAX_SETTLE_ROUNDS; round++) {
    const delayMs =
      round === 0 ? args.initialDelayMs : settleRetryDelayMs(round);
    if (delayMs > 0) {
      await waitForSettleRetry({
        delayMs,
        timers: args.timers,
        visibility: args.visibility,
        setWake: args.setWake,
      });
    }
    if (!args.isActive()) return;
    if (args.visibility !== undefined && !args.visibility.isVisible()) {
      await waitWhileHidden(args.visibility, args.setWake);
    }
    if (!args.isPending()) return;
    await args.reconcile().catch(() => undefined);
    if (!args.isPending()) return;
  }
}

export function useDeadlineSettle(args: {
  readonly game: Accessor<MultiplayerGame | null>;
  readonly stored: Accessor<MultiplayerGame | null>;
  readonly online: Accessor<boolean>;
  readonly turnLimited?: Accessor<boolean>;
  readonly initialDelayMs?: Accessor<number>;
  readonly settle: (gameId: string) => Promise<void>;
  readonly refresh: () => Promise<void>;
}): void {
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  const resume = useClockResume();
  const due = createServerTimedValue(
    (now) => {
      resume();
      return args.online()
        ? multiplayerSettleDue(
            args.game(),
            args.stored(),
            now,
            args.turnLimited?.()
          )
        : null;
    },
    (value) => {
      const game = args.game();
      if (!args.online() || value !== null || game === null) return null;
      return multiplayerDeadlineMs(game);
    }
  );
  const pending = createMemo(() => (args.online() ? due() : null));
  createSteadyEffect(pending, (gameId) => {
    if (gameId === null) return;
    let active = true;
    let wakeRetry: (() => void) | undefined;
    const isPending = (): boolean =>
      active && due() === gameId && args.online();
    const reconcile = async (): Promise<void> => {
      await args.settle(gameId);
      if (active && due() === gameId) await args.refresh();
    };
    void untrack(() =>
      runSettleRounds({
        timers,
        visibility,
        initialDelayMs: Math.max(0, args.initialDelayMs?.() ?? 0),
        isActive: () => active,
        isPending,
        reconcile,
        setWake: (wake) => {
          wakeRetry = wake;
        },
      })
    );
    return () => {
      active = false;
      wakeRetry?.();
    };
  });
}
