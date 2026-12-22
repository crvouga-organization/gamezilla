// @io-wall-ok platform
import {
  OWNER_WITHOUT_LOCK,
  type SyncLeasePort,
  type SyncOwnerLease,
} from './sync-lease-port';

export type { SyncLeasePort, SyncOwnerLease };

function syncOwnerLockName(dbName: string): string {
  return `sync-owner:${dbName}`;
}

function readLockManager(): LockManager | null {
  const locks: LockManager | undefined =
    typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ?? null;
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
  dbName: string,
  requireLock = false
): Promise<SyncOwnerLease> {
  const fallback = requireLock
    ? { isOwner: false, release: () => undefined }
    : OWNER_WITHOUT_LOCK;
  const locks = readLockManager();
  if (locks === null) return fallback;

  return new Promise<SyncOwnerLease>((resolve) => {
    const ownAlone = (): void => resolve(fallback);
    const onLock = (lock: unknown): Promise<void> | undefined => {
      if (lock === null) {
        resolve({ isOwner: false, release: () => undefined });
        return undefined;
      }
      const held = heldLease();
      resolve(held.lease);
      return held.hold;
    };
    try {
      locks
        .request(
          syncOwnerLockName(dbName),
          { mode: 'exclusive', ifAvailable: true },
          onLock
        )
        .catch(ownAlone);
    } catch {
      ownAlone();
    }
  });
}

function waitForSyncOwnerLease(dbName: string): SyncOwnerLease | null {
  const locks = readLockManager();
  if (locks === null) return null;
  const held = heldLease();
  const waiting = new AbortController();
  const handedOver = new Promise<void>((resolve) => {
    locks
      .request(
        syncOwnerLockName(dbName),
        { mode: 'exclusive', signal: waiting.signal },
        () => {
          if (waiting.signal.aborted) return undefined;
          resolve();
          return held.hold;
        }
      )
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

type HideablePage = {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
};

export function releaseLeaseOnceHidden(
  page: HideablePage,
  lease: SyncOwnerLease
): SyncOwnerLease {
  const reportsSuspension = 'onfreeze' in page;
  if (reportsSuspension) return lease;
  const releaseIfHidden = (): void => {
    if (page.visibilityState === 'hidden') lease.release();
  };
  const watch = (): void =>
    page.addEventListener('visibilitychange', releaseIfHidden);
  if (lease.isOwner) watch();
  void lease.handedOver?.then(() => {
    releaseIfHidden();
    watch();
  });
  return lease;
}

export function wallWebSyncLeasePort(): SyncLeasePort {
  return {
    acquire: async (dbName) => {
      const tried = await tryAcquireSyncOwnerLease(dbName);
      const lease = tried.isOwner
        ? tried
        : (waitForSyncOwnerLease(dbName) ?? tried);
      return typeof document === 'undefined'
        ? lease
        : releaseLeaseOnceHidden(document, lease);
    },
  };
}
