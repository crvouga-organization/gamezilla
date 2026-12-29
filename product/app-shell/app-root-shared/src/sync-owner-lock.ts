import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import type { Timers } from '@platform/clock-shared/types';
import {
  OWNER_WITHOUT_LOCK,
  type SyncLeasePort,
  type SyncOwnerLease,
} from './sync-lease-port';

export type { SyncLeasePort, SyncOwnerLease };

const ASK_AGAIN_MS = 10_000;

function syncOwnerLockName(dbName: string): string {
  return `sync-owner:${dbName}`;
}

type OneTime = {
  readonly happened: Promise<void>;
  readonly happen: () => void;
};

function oneTime(): OneTime {
  const state = { resolve: (): void => undefined };
  const happened = new Promise<void>((resolve) => {
    state.resolve = resolve;
  });
  return { happened, happen: () => state.resolve() };
}

function heldLease(): {
  readonly lease: SyncOwnerLease;
  readonly hold: Promise<void>;
} {
  const { happened, happen } = oneTime();
  return { hold: happened, lease: { isOwner: true, release: happen } };
}

export async function tryAcquireSyncOwnerLease(
  locks: TabLocks | null,
  dbName: string,
  requireLock = false
): Promise<SyncOwnerLease> {
  const fallback = requireLock
    ? { isOwner: false, release: () => undefined }
    : OWNER_WITHOUT_LOCK;
  if (locks === null) return fallback;
  const answer = Promise.withResolvers<SyncOwnerLease>();
  const work = (isMine: boolean): Promise<void> | undefined => {
    if (!isMine) {
      answer.resolve({ isOwner: false, release: () => undefined });
      return undefined;
    }
    const held = heldLease();
    answer.resolve(held.lease);
    return held.hold;
  };
  const ask = async (): Promise<void> => {
    await locks.hold(syncOwnerLockName(dbName), { ifAvailable: true }, work);
  };
  void ask().catch(() => answer.resolve(fallback));
  return answer.promise;
}

type SuspendablePage = Pick<
  PageLifecycle,
  | 'announcesFreezing'
  | 'isHidden'
  | 'onFreeze'
  | 'onLeave'
  | 'onResume'
  | 'onReturn'
  | 'onVisibility'
>;

type Suspension = {
  readonly isSuspended: () => boolean;
  readonly watch: (
    hear: (isSuspended: boolean) => void,
    signal: AbortSignal
  ) => void;
};

function suspensionOf(page: SuspendablePage): Suspension {
  const mayFreezeUnannounced = (): boolean =>
    !page.announcesFreezing() && page.isHidden();
  const state = { isSuspended: mayFreezeUnannounced() };
  const hearers = new Set<(isSuspended: boolean) => void>();
  const become = (isSuspended: boolean): void => {
    if (state.isSuspended === isSuspended) return;
    state.isSuspended = isSuspended;
    for (const hear of hearers) hear(isSuspended);
  };
  page.onLeave(() => become(true));
  page.onFreeze(() => become(true));
  page.onResume(() => become(false));
  page.onReturn(() => become(mayFreezeUnannounced()));
  page.onVisibility(() => {
    if (!page.announcesFreezing()) become(page.isHidden());
  });
  return {
    isSuspended: () => state.isSuspended,
    watch: (hear, signal) => {
      hearers.add(hear);
      signal.addEventListener('abort', () => hearers.delete(hear));
    },
  };
}

function releasedOnceSuspended(
  lease: SyncOwnerLease,
  suspension: Suspension
): SyncOwnerLease {
  const life = new AbortController();
  const release = (): void => {
    life.abort();
    lease.release();
  };
  suspension.watch(release, life.signal);
  if (suspension.isSuspended()) release();
  return { ...lease, release };
}

function waitForSyncOwnerLease(
  { locks, timers }: { readonly locks: TabLocks; readonly timers: Timers },
  suspension: Suspension,
  dbName: string
): SyncOwnerLease {
  const handedOver = oneTime();
  const held = heldLease();
  const life = new AbortController();
  const state = { asking: new AbortController(), isMine: false };
  const take = (): void => {
    state.isMine = true;
    timers.clearInterval(askingAgain);
    handedOver.happen();
  };
  const taken = async (signal: AbortSignal): Promise<void> => {
    if (signal.aborted || life.signal.aborted) return;
    take();
    if (suspension.isSuspended()) held.lease.release();
    await held.hold;
  };
  const heldNames = async (): Promise<readonly string[]> => await locks.held();
  const takeIfFree = async (signal: AbortSignal): Promise<void> => {
    const names = await heldNames().catch(() => null);
    if (signal.aborted || life.signal.aborted || state.isMine) return;
    if (names !== null && !names.includes(syncOwnerLockName(dbName))) take();
  };
  const ask = (): void => {
    state.asking.abort();
    state.asking = new AbortController();
    const { signal } = state.asking;
    if (suspension.isSuspended()) {
      void takeIfFree(signal);
      return;
    }
    void locks
      .hold(syncOwnerLockName(dbName), { signal }, (isMine) =>
        isMine ? taken(signal) : undefined
      )
      .catch(() => undefined);
  };
  const askingAgain = timers.setInterval(ask, ASK_AGAIN_MS);
  suspension.watch((isSuspended) => {
    if (state.isMine) held.lease.release();
    else if (isSuspended) state.asking.abort();
    else ask();
  }, life.signal);
  ask();
  return {
    isOwner: false,
    handedOver: handedOver.happened,
    release: () => {
      timers.clearInterval(askingAgain);
      life.abort();
      state.asking.abort();
      held.lease.release();
    },
  };
}

export function createSyncLeasePort({
  locks,
  page,
  timers,
}: {
  readonly locks: TabLocks | null;
  readonly page: SuspendablePage;
  readonly timers: Timers;
}): SyncLeasePort {
  const suspension = suspensionOf(page);
  return {
    acquire: async (dbName) => {
      const tried = await tryAcquireSyncOwnerLease(locks, dbName);
      return tried.isOwner || locks === null
        ? releasedOnceSuspended(tried, suspension)
        : waitForSyncOwnerLease({ locks, timers }, suspension, dbName);
    },
  };
}
