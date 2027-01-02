import type { Timers } from '@platform/clock-shared/types';

const CHECK_EVERY_MS = 10_000;
const SETTLE_EVERY_MS = 1_000;
const RETRY_MS = 60_000;
const EARLY_RETRY_MS = 3_000;
const AWAY_MS = 5_000;
const LONG_AWAY_MS = 60_000;
const RETURNED_MS = 10_000;
const UNTOUCHED_MS = 5 * 60_000;
const UNTOUCHED_UNSEEN_MS = 60_000;
const ABANDONED_MS = 30 * 60_000;

/** `early`: the servers still answer with the release before this one. */
export type RestartOutcome = 'restarting' | 'interrupted' | 'early';

export type StagedUpdate = {
  readonly id: string;
  readonly apply: (mayRestart: () => boolean) => Promise<RestartOutcome>;
};

export type QuietMoment = {
  readonly idleMs: () => number;
  readonly isBusy: () => boolean;
  readonly wouldLose: () => boolean;
  readonly isBroken: () => boolean;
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
  readonly restartsUnseen: boolean;
  readonly find: (
    staged: StagedUpdate | undefined
  ) => Promise<StagedUpdate | undefined>;
  readonly onPlaying: (isPlaying: boolean) => void;
  readonly onWaiting?: () => void;
};

export function isPlaying(moment: QuietMoment): boolean {
  return (
    !moment.isBroken() && moment.isBusy() && moment.idleMs() < ABANDONED_MS
  );
}

export function canRestart(
  moment: QuietMoment,
  awayMs: number | undefined,
  untouchedMs = UNTOUCHED_MS
): boolean {
  if (moment.wouldLose()) return false;
  if (moment.isBroken()) return true;
  const away = awayMs ?? 0;
  if (moment.isBusy()) return Math.max(moment.idleMs(), away) >= ABANDONED_MS;
  return away >= AWAY_MS || moment.idleMs() >= untouchedMs;
}

function createPresence(ports: LiveUpdatePorts) {
  const { now, lifecycle, moment } = ports;
  let leftAt = lifecycle.isForeground() ? undefined : now();
  let returnedAt = -Infinity;
  let wasAwayMs = 0;
  const justReturnedFrom = (): number | undefined => {
    const sinceReturn = now() - returnedAt;
    return ports.restartsUnseen &&
      wasAwayMs >= LONG_AWAY_MS &&
      sinceReturn < RETURNED_MS &&
      moment.idleMs() >= sinceReturn
      ? wasAwayMs
      : undefined;
  };
  return {
    leave: () => {
      leftAt ??= now();
    },
    comeBack: () => {
      wasAwayMs = leftAt === undefined ? 0 : now() - leftAt;
      leftAt = undefined;
      returnedAt = now();
    },
    awayMs: () => (leftAt === undefined ? justReturnedFrom() : now() - leftAt),
    moment: {
      ...moment,
      idleMs: () => Math.min(moment.idleMs(), now() - returnedAt),
    },
  };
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
  work: ReturnType<typeof createWork>,
  presence: ReturnType<typeof createPresence>
) {
  const { now } = ports;
  const { moment } = presence;
  let staged: StagedUpdate | undefined;
  let retryAt = -Infinity;
  const untouchedMs = ports.restartsUnseen ? UNTOUCHED_UNSEEN_MS : UNTOUCHED_MS;
  const mayRestart = () => canRestart(moment, presence.awayMs(), untouchedMs);
  const settle = () => {
    ports.onPlaying(isPlaying(moment));
    if (!staged || !work.mayStart()) return;
    ports.onWaiting?.();
    if (now() < retryAt || !mayRestart()) return;
    const { apply } = staged;
    retryAt = now() + RETRY_MS;
    void work.run(async () => {
      const outcome = await apply(mayRestart);
      if (outcome === 'interrupted') retryAt = -Infinity;
      if (outcome === 'early') retryAt = now() + EARLY_RETRY_MS;
    });
  };
  return {
    staged: () => staged,
    accept: (found: StagedUpdate | undefined) => {
      if (found?.id !== staged?.id) retryAt = -Infinity;
      staged = found;
    },
    settle,
  };
}

function createTicker(timers: LiveUpdatePorts['timers'], tick: () => void) {
  let ticking: unknown;
  const stop = () => {
    if (ticking !== undefined) timers.clearInterval(ticking);
    ticking = undefined;
  };
  return {
    run: (isNeeded: boolean) => {
      if (isNeeded) ticking ??= timers.setInterval(tick, SETTLE_EVERY_MS);
      else stop();
    },
    stop,
  };
}

export function keepAppCurrent(ports: LiveUpdatePorts): {
  readonly check: () => void;
  readonly stop: () => void;
} {
  const { timers, lifecycle } = ports;
  const work = createWork(ports);
  const presence = createPresence(ports);
  const restarter = createRestarter(ports, work, presence);
  const ticker = createTicker(timers, restarter.settle);
  const isNative = !ports.worksInBackground;
  const check = () => {
    ports.onPlaying(isPlaying(presence.moment));
    if (!work.mayStart()) return;
    void work
      .run(async () => {
        const found = await ports.find(restarter.staged());
        if (work.isStopped()) return;
        restarter.accept(found);
        ticker.run(isNative || found !== undefined);
      })
      .then(restarter.settle);
  };

  ticker.run(isNative);
  check();
  const polling = timers.setInterval(check, CHECK_EVERY_MS);
  const unsubscribe = lifecycle.subscribe((event) => {
    if (event === 'background') {
      presence.leave();
      restarter.settle();
      return;
    }
    if (event === 'foreground') presence.comeBack();
    if (event !== 'offline') check();
  });
  return {
    check,
    stop: () => {
      work.stop();
      unsubscribe();
      timers.clearInterval(polling);
      ticker.stop();
      ports.onPlaying(false);
    },
  };
}
