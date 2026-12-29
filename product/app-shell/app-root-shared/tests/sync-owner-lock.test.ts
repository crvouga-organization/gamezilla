import { describe, expect, test } from 'bun:test';
import {
  createInMemoryPage,
  type InMemoryPage,
} from '@platform/browser-shared/in-memory-page-lifecycle';
import { createInMemoryTabLocks } from '@platform/browser-shared/in-memory-tab-locks';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createInMemorySyncLeasePort } from '@product/app-root-shared/sync-lease-port';
import {
  createSyncLeasePort,
  tryAcquireSyncOwnerLease,
} from '@product/app-root-shared/sync-owner-lock';

function refusingLocks(hold: () => Promise<never>): TabLocks {
  return { hold, held: () => Promise.resolve([]) };
}

const rejecting = refusingLocks(() =>
  Promise.reject(new DOMException('The document is sandboxed', 'SecurityError'))
);
const throwing = refusingLocks(() => {
  throw new TypeError('locks.request is not a function');
});

async function withoutPromiseTry(run: () => Promise<void>): Promise<void> {
  const native = Object.getOwnPropertyDescriptor(Promise, 'try');
  Reflect.deleteProperty(Promise, 'try');
  try {
    expect('try' in Promise).toBe(false);
    await run();
  } finally {
    if (native) Object.defineProperty(Promise, 'try', native);
  }
}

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

  // regression: app-needs-promise-try-to-open
  test('a browser without Promise.try still boots, and one tab owns', () =>
    withoutPromiseTry(async () => {
      const locks = createInMemoryTabLocks();
      const first = await tryAcquireSyncOwnerLease(locks, 'db');
      const second = await tryAcquireSyncOwnerLease(locks, 'db');
      const alone = await tryAcquireSyncOwnerLease(throwing, 'db');
      expect(first.isOwner).toBe(true);
      expect(second.isOwner).toBe(false);
      expect(alone.isOwner).toBe(true);
    }));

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

const LOCK = 'sync-owner:db';

function openTabs() {
  const locks = createInMemoryTabLocks();
  const { timers, clock } = createHarnessClock();
  const open = async (page: InMemoryPage) =>
    createSyncLeasePort({ locks, page: page.page, timers }).acquire('db');
  return { locks, advance: clock.advance, open };
}

async function heldLater(locks: TabLocks): Promise<readonly string[]> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  return locks.held();
}

async function isHeldAfter(
  suspend: (tab: InMemoryPage) => void,
  announcesFreezing: boolean
): Promise<boolean> {
  const { locks, open } = openTabs();
  const tab = createInMemoryPage({ announcesFreezing });
  await open(tab);
  suspend(tab);
  const held = await heldLater(locks);
  return held.includes(LOCK);
}

describe('a page that stops running', () => {
  test('gives up the sync lease when hidden', async () => {
    const isHeld = await isHeldAfter((tab) => tab.setHidden(true), false);
    expect(isHeld).toBe(false);
  });

  test('keeps the sync lease while hidden where the browser reports freezing', async () => {
    const isHeldHidden = await isHeldAfter((tab) => tab.setHidden(true), true);
    const isHeldFrozen = await isHeldAfter((tab) => tab.freeze(), true);
    expect([isHeldHidden, isHeldFrozen]).toEqual([true, false]);
  });

  test('a tab already waiting takes over when the owner page is left but kept for a return', async () => {
    const { locks, open } = openTabs();
    const owner = createInMemoryPage();
    const first = await open(owner);
    const second = await open(createInMemoryPage());
    expect([first.isOwner, second.isOwner]).toEqual([true, false]);
    owner.leave(true);
    await second.handedOver;
    expect(locks.waiting(LOCK)).toBe(0);
  });
});

describe('a page that waits for the sync lease', () => {
  test('a page that is frozen while it asks does not keep the lease', async () => {
    const { locks, open } = openTabs();
    const tab = createInMemoryPage();
    const asking = open(tab);
    tab.freeze();
    const lease = await asking;
    expect(lease.isOwner).toBe(true);
    const held = await heldLater(locks);
    expect(held).toEqual([]);
  });

  test('a frozen page does not stand in line, and asks again when it goes on', async () => {
    const { locks, open } = openTabs();
    const waiting = createInMemoryPage();
    const first = await open(createInMemoryPage());
    const second = await open(waiting);
    expect(locks.waiting(LOCK)).toBe(1);
    waiting.freeze();
    expect(locks.waiting(LOCK)).toBe(0);
    first.release();
    waiting.resume();
    await second.handedOver;
    const held = await heldLater(locks);
    expect(held).toEqual([LOCK]);
  });

  const hiddenPageTakesOver = async (): Promise<void> => {
    const { locks, open, advance } = openTabs();
    const waiting = createInMemoryPage({ announcesFreezing: false });
    const first = await open(createInMemoryPage());
    const second = await open(waiting);
    waiting.setHidden(true);
    first.release();
    await heldLater(locks);
    advance(10_000);
    await second.handedOver;
    const held = await heldLater(locks);
    expect(held).toEqual([]);
  };

  test(
    'a hidden page takes over without standing in line where freezing is not reported',
    hiddenPageTakesOver
  );

  // regression: app-needs-promise-try-to-open
  test('a hidden page takes over in a browser without Promise.try', () =>
    withoutPromiseTry(hiddenPageTakesOver));

  test('a page that gave up waiting never asks again', async () => {
    const { locks, open, advance } = openTabs();
    const waiting = createInMemoryPage();
    await open(createInMemoryPage());
    const second = await open(waiting);
    second.release();
    waiting.freeze();
    waiting.resume();
    advance(10_000);
    expect(locks.waiting(LOCK)).toBe(0);
  });
});

describe('a hidden page that takes over', () => {
  // regression: suspended-page-held-the-sync-lock-when-frozen
  test('a hidden page that takes over never holds the lock, so a tab that runs still gets it', async () => {
    const locks = createInMemoryTabLocks();
    const { timers, clock } = createHarnessClock();
    const page = { isFrozen: false };
    const freezesAfterGrant: TabLocks = {
      ...locks,
      hold: (name, how, work) =>
        page.isFrozen && how.ifAvailable === true
          ? locks.hold(name, how, () => new Promise<never>(() => undefined))
          : locks.hold(name, how, work),
    };
    const open = (tabLocks: TabLocks, page: InMemoryPage) =>
      createSyncLeasePort({ locks: tabLocks, page: page.page, timers }).acquire(
        'db'
      );
    const first = await open(locks, createInMemoryPage());
    const hidden = createInMemoryPage({ announcesFreezing: false });
    const second = await open(freezesAfterGrant, hidden);
    hidden.setHidden(true);
    page.isFrozen = true;
    first.release();
    await heldLater(locks);
    clock.advance(10_000);
    await second.handedOver;
    await heldLater(locks);
    const third = await open(locks, createInMemoryPage());
    expect(third.isOwner).toBe(true);
  });
});
