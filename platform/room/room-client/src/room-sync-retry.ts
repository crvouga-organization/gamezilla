import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Random } from '@platform/uuid-shared/create-id';
import { createReadmission } from './room-readmission';

const SYNC_RETRY_BASE_MS = 5_000;
const SYNC_RETRY_MAX_MS = 60_000;
const MAX_SYNC_ATTEMPTS = 8;

export type SyncRetry = {
  readonly arm: () => void;
  readonly noteProgress: () => void;
  readonly pause: () => void;
  readonly connectionClosed: () => void;
  readonly cancel: () => void;
};

function syncRetryDelayMs(attempt: number, random: Random | undefined): number {
  assert.nonNegativeInteger(attempt, 'sync retry attempt must be non-negative');
  const exponent = Math.min(Math.max(0, attempt - 1), 6);
  const cap = Math.min(SYNC_RETRY_MAX_MS, SYNC_RETRY_BASE_MS * 2 ** exponent);
  if (random === undefined) return cap;
  return Math.floor(cap * (0.5 + 0.5 * random()));
}

export function createSyncRetry(args: {
  readonly timers: Timers;
  readonly isPending: () => boolean;
  readonly sendSync: () => void;
  readonly reconnect: (() => void) | undefined;
  readonly random?: Random | undefined;
}): SyncRetry {
  let timer: unknown | null = null;
  let retries = 0;
  let isReopening = false;

  const pause = (): void => {
    if (timer === null) return;
    args.timers.clearTimeout(timer);
    timer = null;
  };

  const cancel = (): void => {
    pause();
    retries = 0;
  };

  const connectionClosed = (): void => {
    if (isReopening) pause();
    else cancel();
  };

  const noteProgress = (): void => {
    retries = 0;
  };

  const arm = (): void => {
    pause();
    isReopening = false;
    if (!args.isPending()) return;
    if (retries >= MAX_SYNC_ATTEMPTS) return;
    const delayMs = syncRetryDelayMs(retries, args.random);
    timer = args.timers.setTimeout(() => {
      timer = null;
      if (!args.isPending()) {
        retries = 0;
        return;
      }
      if (retries === 0 || args.reconnect === undefined) {
        retries += 1;
        args.sendSync();
        return;
      }
      retries += 1;
      isReopening = true;
      args.reconnect();
    }, delayMs);
  };

  return { arm, noteProgress, pause, connectionClosed, cancel };
}

export function createRoomRetries(args: {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly isPending: () => boolean;
  readonly sendSync: () => void;
  readonly reconnect: (() => void) | undefined;
  readonly random?: Random | undefined;
}) {
  return {
    readmission: createReadmission({
      clock: args.clock,
      reconnect: args.reconnect,
      random: args.random,
    }),
    syncRetry: createSyncRetry({
      timers: args.timers,
      isPending: args.isPending,
      sendSync: args.sendSync,
      reconnect: args.reconnect,
      random: args.random,
    }),
  };
}
