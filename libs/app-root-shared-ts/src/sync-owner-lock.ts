import type { PageLifecycle } from '@pkgs/browser-root-shared-ts/page-lifecycle';
import type { TabLocks } from '@pkgs/browser-root-shared-ts/tab-locks';
import {
  OWNER_WITHOUT_LOCK,
  type SyncLeasePort,
  type SyncOwnerLease,
} from './sync-lease-port';

export type { SyncLeasePort, SyncOwnerLease };

function syncOwnerLockName(dbName: string): string {
  return `sync-owner:${dbName}`;
}

function heldLease(): {
  readonly lease: SyncOwnerLease;
  readonly hold: Promise<void>;
} {
  let released = false;
  let releaseHold: (() => void) | null = null;
  const hold = new Promise<void>((release) => {
    releaseHold = release;
  });
  return {
    hold,
    lease: {
      isOwner: true,
      release: () => {
        if (released) return;
        released = true;
        releaseHold?.();
      },
    },
  };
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
  void Promise.try(() =>
    locks.hold(syncOwnerLockName(dbName), { ifAvailable: true }, work)
  ).catch(() => answer.resolve(fallback));
  return answer.promise;
}

function waitForSyncOwnerLease(
  locks: TabLocks,
  dbName: string
): SyncOwnerLease {
  const held = heldLease();
  const waiting = new AbortController();
  const { signal } = waiting;
  const handedOver = new Promise<void>((resolve) => {
    void locks
      .hold(syncOwnerLockName(dbName), { signal }, () => {
        if (signal.aborted) return undefined;
        resolve();
        return held.hold;
      })
      .catch(() => undefined);
  });
  return {
    isOwner: false,
    handedOver,
    release: () => {
      waiting.abort();
      held.lease.release();
    },
  };
}

type SuspendablePage = Pick<
  PageLifecycle,
  'announcesFreezing' | 'isHidden' | 'onFreeze' | 'onLeave' | 'onVisibility'
>;

export function releaseLeaseOnceSuspended(
  page: SuspendablePage,
  lease: SyncOwnerLease
): SyncOwnerLease {
  const watch = (): void => {
    page.onLeave(() => lease.release());
    if (page.announcesFreezing()) page.onFreeze(() => lease.release());
    else {
      if (page.isHidden()) lease.release();
      page.onVisibility((isHidden) => {
        if (isHidden) lease.release();
      });
    }
  };
  if (lease.isOwner) watch();
  void lease.handedOver?.then(watch);
  return lease;
}

export function createSyncLeasePort({
  locks,
  page,
}: {
  readonly locks: TabLocks | null;
  readonly page: SuspendablePage;
}): SyncLeasePort {
  return {
    acquire: async (dbName) => {
      const tried = await tryAcquireSyncOwnerLease(locks, dbName);
      const lease =
        tried.isOwner || locks === null
          ? tried
          : waitForSyncOwnerLease(locks, dbName);
      return releaseLeaseOnceSuspended(page, lease);
    },
  };
}
