import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { createSharedWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { BOOT_STUCK_MESSAGE } from '@product/app-root-client/boot-error-message';
import { createDeferredSyncEngine } from '@product/app-root-client/deferred-sync-engine';
import { syncEngineDouble } from './sync-engine-double';

const SPACES = sql<{ id: string }>`SELECT id FROM spaces`;
const ONE_SPACE = [{ id: 'space-1' }];

function databaseWithOneSpace() {
  const listeners = new Set<() => void>();
  let answered = false;
  let openReads = 0;
  const { watch } = createSharedWatchRegistry(() => {
    openReads += 1;
    return {
      getSnapshot: () => (answered ? ONE_SPACE : []),
      getHydrated: () => answered,
      isCurrent: () => answered,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      close: () => {
        openReads -= 1;
      },
    };
  });
  return {
    engine: syncEngineDouble({ watch }),
    answer: () => {
      answered = true;
      for (const listener of [...listeners]) listener();
    },
    openReads: () => openReads,
  };
}

function screenOn(engine: SyncEngine) {
  const read = engine.watch(SPACES);
  let seen: readonly unknown[] = [];
  return {
    show: () =>
      read.subscribe(() => {
        seen = read.getSnapshot();
      }),
    seen: () => seen,
  };
}

function firstVisit() {
  const standIn = createDeferredSyncEngine();
  const database = databaseWithOneSpace();
  return {
    engine: standIn.ready.engine,
    database,
    open: () => standIn.attach({ ...standIn.ready, engine: database.engine }),
  };
}

// regression: screen-left-early-never-loads
test('a screen left before its database opens shows its rows on return', () => {
  const visit = firstVisit();
  const screen = screenOn(visit.engine);
  screen.show()();
  const leave = screen.show();
  visit.open();
  visit.database.answer();
  expect(screen.seen()).toEqual(ONE_SPACE);
  leave();
  expect(visit.database.openReads()).toBe(0);
});

test('a screen left before its first answer shows its rows on return', () => {
  const visit = firstVisit();
  const screen = screenOn(visit.engine);
  const leave = screen.show();
  visit.open();
  leave();
  screen.show();
  visit.database.answer();
  expect(screen.seen()).toEqual(ONE_SPACE);
});

test('a screen shown again only after its database opened shows its rows', () => {
  const visit = firstVisit();
  const screen = screenOn(visit.engine);
  screen.show()();
  visit.open();
  screen.show();
  visit.database.answer();
  expect(screen.seen()).toEqual(ONE_SPACE);
});

test('a screen shown again while its database opens lets go of it once left', () => {
  const visit = firstVisit();
  const other = screenOn(visit.engine);
  visit.database.answer();
  let leaveOther = (): void => undefined;
  const leaveFirst = visit.engine.watch(SPACES).subscribe(() => {
    leaveOther();
    leaveOther = other.show();
  });
  leaveOther = other.show();
  visit.open();
  expect(visit.database.openReads()).toBe(1);
  leaveOther();
  leaveFirst();
  expect(visit.database.openReads()).toBe(0);
});

test('a late database serves new subscriptions after the startup warning', async () => {
  const standIn = createDeferredSyncEngine();
  const { engine } = standIn.ready;
  const opening = engine.waitForFirstSync();
  const stuck = new Error(BOOT_STUCK_MESSAGE);
  standIn.fail(stuck);
  await expect(opening).rejects.toBe(stuck);
  await expect(engine.waitForFirstSync()).rejects.toBe(stuck);

  let subscriptions = 0;
  const opened = syncEngineDouble({
    subscribeQueries: () => {
      subscriptions += 1;
      return {
        ready: Promise.resolve(true),
        unsubscribe: () => {
          subscriptions -= 1;
        },
      };
    },
  });
  standIn.attach({ ...standIn.ready, engine: opened });
  await engine.waitForFirstSync();
  const config = engine.subscribeQueries([
    { name: 'clientConfig', params: {} },
  ]);
  try {
    expect(await config.ready).toBe(true);
    expect(subscriptions).toBe(1);
  } finally {
    config.unsubscribe();
  }
  expect(subscriptions).toBe(0);
});
