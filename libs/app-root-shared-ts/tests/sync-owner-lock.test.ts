import { describe, expect, test } from 'bun:test';
import { createInMemorySyncLeasePort } from '@libs/app-root-shared-ts/sync-lease-port';
import {
  createSyncLeasePort,
  releaseLeaseOnceSuspended,
  tryAcquireSyncOwnerLease,
} from '@libs/app-root-shared-ts/sync-owner-lock';
import {
  createInMemoryPage,
  type InMemoryPage,
} from '@pkgs/browser-root-shared-ts/in-memory-page-lifecycle';
import { createInMemoryTabLocks } from '@pkgs/browser-root-shared-ts/in-memory-tab-locks';
import type { TabLocks } from '@pkgs/browser-root-shared-ts/tab-locks';

function refusingLocks(hold: () => Promise<never>): TabLocks {
  return { hold, held: () => Promise.resolve([]) };
}

const rejecting = refusingLocks(() =>
  Promise.reject(new DOMException('The document is sandboxed', 'SecurityError'))
);
const throwing = refusingLocks(() => {
  throw new TypeError('locks.request is not a function');
});

test('identity claims require actual exclusivity when locks are unavailable or fail', async () => {
  for (const locks of [null, rejecting, throwing])
    expect(
      (await tryAcquireSyncOwnerLease(locks, 'identity', true)).isOwner
    ).toBe(false);
});

describe('the sync owner lease', () => {
  test('a host without Web Locks owns alone', async () => {
    expect((await tryAcquireSyncOwnerLease(null, 'db')).isOwner).toBe(true);
  });

  test('the first tab owns and releasing frees the lock', async () => {
    const locks = createInMemoryTabLocks();
    const lease = await tryAcquireSyncOwnerLease(locks, 'db');
    expect(lease.isOwner).toBe(true);
    expect((await tryAcquireSyncOwnerLease(locks, 'db')).isOwner).toBe(false);
    lease.release();
    lease.release();
    await locks.hold('sync-owner:db', {}, () => undefined);
  });

  // regression: sync-owner-lock-request-rejected
  test('a browser that rejects the lock request still boots, owning alone', async () => {
    expect((await tryAcquireSyncOwnerLease(rejecting, 'db')).isOwner).toBe(
      true
    );
  });

  // regression: sync-owner-lock-request-rejected
  test('a browser whose lock request throws still boots, owning alone', async () => {
    expect((await tryAcquireSyncOwnerLease(throwing, 'db')).isOwner).toBe(true);
  });

  test('in-memory SyncLeasePort grants exclusive ownership per dbName until released', async () => {
    const port = createInMemorySyncLeasePort();
    const first = await port.acquire('app-db');
    const second = await port.acquire('app-db');
    const otherDb = await port.acquire('other-db');
    expect(first.isOwner).toBe(true);
    expect(second.isOwner).toBe(false);
    expect(otherDb.isOwner).toBe(true);
    first.release();
    first.release();
    const third = await port.acquire('app-db');
    expect(third.isOwner).toBe(true);
    third.release();
    otherDb.release();
  });
});

describe('a page that stops running', () => {
  function releasesOn(
    suspend: (tab: InMemoryPage) => void,
    announcesFreezing: boolean
  ): number {
    let released = 0;
    const tab = createInMemoryPage({ announcesFreezing });
    releaseLeaseOnceSuspended(tab.page, {
      isOwner: true,
      release: () => {
        released += 1;
      },
    });
    suspend(tab);
    return released;
  }

  test('gives up the sync lease when hidden', () => {
    expect(releasesOn((tab) => tab.setHidden(true), false)).toBe(1);
  });

  test('keeps the sync lease while hidden where the browser reports freezing', () => {
    expect(releasesOn((tab) => tab.setHidden(true), true)).toBe(0);
    expect(releasesOn((tab) => tab.freeze(), true)).toBe(1);
  });

  test('a tab already waiting takes over when the owner page is left but kept for a return', async () => {
    const locks = createInMemoryTabLocks();
    const owner = createInMemoryPage();
    const other = createInMemoryPage();
    const first = await createSyncLeasePort({
      locks,
      page: owner.page,
    }).acquire('db');
    const second = await createSyncLeasePort({
      locks,
      page: other.page,
    }).acquire('db');
    expect([first.isOwner, second.isOwner]).toEqual([true, false]);
    owner.leave(true);
    await second.handedOver;
    expect(locks.waiting('sync-owner:db')).toBe(0);
  });
});
