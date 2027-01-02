import type { Timers } from '@platform/clock-shared/types';

export const CHECK_EVERY_MS = 10_000;
const SETTLE_EVERY_MS = 1_000;
const QUIET_MS = 5_000;
const QUIET_WHILE_BUSY_MS = 30_000;
const OVERDUE_MS = 5 * 60_000;
const QUIET_WHEN_OVERDUE_MS = 10_000;
const RETRY_MS = 60_000;

export type StagedUpdate = {
  readonly id: string;
  readonly apply: () => Promise<void>;
};

export type QuietMoment = {
  readonly idleMs: () => number;
  readonly isBusy: () => boolean;
  readonly wouldLose: () => boolean;
};

export type LiveUpdatePorts = {
  readonly timers: Pick<Timers, 'setInterval' | 'clearInterval'>;
  readonly now: () => number;
  readonly lifecycle: {
    readonly isForeground: () => boolean;
    readonly isOnline: () => boolean;
    readonly subscribe: (
      cb: (event: 'foreground' | 'background' | 'online' | 'offline') => void
    ) => () => void;
  };
  readonly moment: QuietMoment;
  readonly worksInBackground: boolean;
  readonly find: (
    staged: StagedUpdate | undefined
  ) => Promise<StagedUpdate | undefined>;
  readonly onWaiting?: () => void;
};

export function canRestart(
  moment: QuietMoment,
  state: { readonly foreground: boolean; readonly waitedMs: number }
): boolean {
  if (moment.wouldLose()) return false;
  if (!state.foreground) return true;
  const busyMs =
    state.waitedMs >= OVERDUE_MS ? QUIET_WHEN_OVERDUE_MS : QUIET_WHILE_BUSY_MS;
  return moment.idleMs() >= (moment.isBusy() ? busyMs : QUIET_MS);
}

function createWork(ports: LiveUpdatePorts) {
  let busy = false;
  let stopped = false;
  const { lifecycle } = ports;
  return {
    mayStart: () =>
      !stopped &&
      !busy &&
      lifecycle.isOnline() &&
      (ports.worksInBackground || lifecycle.isForeground()),
    run: async (task: () => Promise<void>): Promise<void> => {
      busy = true;
      await task().catch(() => undefined);
      busy = false;
    },
    isStopped: () => stopped,
    stop: () => {
      stopped = true;
    },
  };
}

function createRestarter(
  ports: LiveUpdatePorts,
  work: ReturnType<typeof createWork>
) {
  const { timers, now, lifecycle, moment } = ports;
  let staged: StagedUpdate | undefined;
  let waitingSince = 0;
  let retryAt = -Infinity;
  let settling: unknown;

  const settle = () => {
    if (!staged || !work.mayStart()) return;
    ports.onWaiting?.();
    const waitedMs = now() - waitingSince;
    const foreground = lifecycle.isForeground();
    if (now() < retryAt || !canRestart(moment, { foreground, waitedMs }))
      return;
    retryAt = now() + RETRY_MS;
    void work.run(staged.apply);
  };
  const stop = () => {
    if (settling !== undefined) timers.clearInterval(settling);
    settling = undefined;
  };
  return {
    staged: () => staged,
    accept: (found: StagedUpdate | undefined) => {
      if (found && !staged) waitingSince = now();
      staged = found;
      if (found) settling ??= timers.setInterval(settle, SETTLE_EVERY_MS);
      else stop();
    },
    settle,
    stop,
  };
}

export function keepAppCurrent(ports: LiveUpdatePorts): {
  readonly check: () => void;
  readonly stop: () => void;
} {
  const { timers, lifecycle } = ports;
  const work = createWork(ports);
  const restarter = createRestarter(ports, work);
  const check = () => {
    if (!work.mayStart()) return;
    void work
      .run(async () => {
        const found = await ports.find(restarter.staged());
        if (!work.isStopped()) restarter.accept(found);
      })
      .then(restarter.settle);
  };

  check();
  const polling = timers.setInterval(check, CHECK_EVERY_MS);
  const unsubscribe = lifecycle.subscribe((event) => {
    if (event === 'foreground' || event === 'online') check();
    else if (event === 'background') restarter.settle();
  });
  return {
    check,
    stop: () => {
      work.stop();
      unsubscribe();
      timers.clearInterval(polling);
      restarter.stop();
    },
  };
}
