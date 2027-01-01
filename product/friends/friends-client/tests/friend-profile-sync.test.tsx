import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import {
  createSqlWatchRegistry,
  isRowRecords,
} from '@platform/sync-engine-client/shared-watch-registry';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
} from '@platform/sync-engine-snapshots-client/sync-status';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { useFriendUserProfile } from '@product/friends-client/use-friend-user-profile';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import type { ProfileRow } from '@product/profile-shared/profile-row-sql';

import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeRowEngine, type Row } from './fake-sync-engine';

afterEach(cleanup);

type ProfileData = ProfileRow & { deleted_at?: string | null };

function statusSource(initial: Partial<SyncEngineStatus>) {
  let status: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    hasEverSynced: true,
    ...initial,
  };
  const listeners = new Set<(value: SyncEngineStatus) => void>();
  return {
    status: {
      getSnapshot: () => status,
      subscribe: (listener: (value: SyncEngineStatus) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    set: (next: Partial<SyncEngineStatus>) => {
      status = { ...status, ...next };
      for (const listener of listeners) listener(status);
    },
  };
}

function rowSource() {
  let rows: readonly ProfileData[] = [];
  const listeners = new Set<() => void>();
  return {
    watch: () => ({
      getSnapshot: () => rows,
      getHydrated: () => true,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    }),
    set: (next: readonly ProfileData[]) => {
      rows = next;
      for (const listener of listeners) listener();
    },
  };
}

function subscriptionSource() {
  const subscriptions: { resolve: () => void; closed: boolean }[] = [];
  return {
    subscriptions,
    subscribeQuery: () => {
      const pending = Promise.withResolvers<void>();
      const item = { resolve: () => pending.resolve(), closed: false };
      subscriptions.push(item);
      return {
        waitForFirstSync: () => pending.promise,
        unsubscribe: () => {
          item.closed = true;
        },
      };
    },
  };
}

function emptyStorage() {
  return new SecureStorageStore({
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
}

type Watch = Parameters<typeof fakeRowEngine>[0];

function profileProbe(
  initialStatus: Partial<SyncEngineStatus> = {},
  watch?: Watch
) {
  const status = statusSource(initialStatus);
  const rows = rowSource();
  const queries = subscriptionSource();
  let refreshes = 0;
  const engine = fakeRowEngine(watch ?? rows.watch, {
    status: status.status,
    refreshQueries: async () => {
      refreshes += 1;
    },
    subscribeQuery: queries.subscribeQuery,
  });
  const [id, setId] = createSignal('alice');
  let state: ReturnType<typeof useFriendUserProfile> | undefined;
  function Probe() {
    state = useFriendUserProfile(id);
    return null;
  }
  const view = render(() => (
    <SecureStorageStoreProvider value={emptyStorage()}>
      <SyncEngineProvider value={engine}>
        <TaskSession
          scope="content"
          destination={{
            push: () => undefined,
            replace: () => undefined,
            back: () => undefined,
            canGoBack: () => false,
          }}
        >
          <Probe />
        </TaskSession>
      </SyncEngineProvider>
    </SecureStorageStoreProvider>
  ));
  if (state === undefined) throw new Error('Profile probe did not mount');
  return {
    state,
    setId: (next: string) => {
      setId(next);
      flush();
    },
    subscriptions: queries.subscriptions,
    unmount: view.unmount,
    refreshes: () => refreshes,
    setRows: (next: readonly ProfileData[]) => {
      rows.set(next);
      flush();
    },
    setStatus: (next: Partial<SyncEngineStatus>) => {
      status.set(next);
      flush();
    },
  };
}

test('an empty local profile waits for its own first sync before becoming unavailable', async () => {
  // regression: friend-profile-empty-before-sync
  const probe = profileProbe();
  expect(probe.state.loading()).toBe(true);
  expect(probe.state.unavailable()).toBe(false);
  expect(probe.state.unreachable()).toBe(false);
  probe.subscriptions[0]?.resolve();
  await waitFor(() => expect(probe.state.unavailable()).toBe(true));
  expect(probe.state.loading()).toBe(false);
});

for (const failure of [
  { online: false },
  { lastError: 'server unavailable' },
] as const) {
  test(`an unsynced profile offers recovery when ${JSON.stringify(failure)}`, () => {
    // regression: friend-profile-empty-before-sync
    const probe = profileProbe(failure);
    expect(probe.state.unreachable()).toBe(true);
    expect(probe.state.unavailable()).toBe(false);
    expect(probe.state.loading()).toBe(false);
    probe.state.refreshProfile();
    expect(probe.refreshes()).toBe(1);
    probe.setStatus({ online: true, lastError: null });
    expect(probe.state.unreachable()).toBe(false);
    expect(probe.state.loading()).toBe(true);
  });
}

test('a previous profile response cannot mark the next profile unavailable', async () => {
  // regression: friend-profile-empty-before-sync
  const probe = profileProbe();
  const alice = probe.subscriptions[0];
  probe.setId('bob');
  expect(alice?.closed).toBe(true);
  alice?.resolve();
  await Promise.resolve();
  expect(probe.state.profile().userId).toBe('bob');
  expect(probe.state.loading()).toBe(true);
  expect(probe.state.unavailable()).toBe(false);
  probe.subscriptions[1]?.resolve();
  await waitFor(() => expect(probe.state.unavailable()).toBe(true));
  probe.unmount();
  expect(probe.subscriptions.every((item) => item.closed)).toBe(true);
});

test('a cached row cannot name a different person while their profile opens offline', () => {
  const probe = profileProbe({ online: false });
  probe.setRows([
    {
      id: 'alice',
      username: markWritten('username', 'alice_plays'),
      avatar_config: 'avatar-alice',
      created_at: null,
      username_changed_at: null,
      account_kind: null,
    },
  ]);
  expect(storedText(probe.state.profile().username)).toBe('alice_plays');
  probe.setId('bob');
  expect(probe.state.profile()).toEqual({
    userId: 'bob',
    username: markWritten('username', ''),
    avatarConfig: null,
  });
  expect(probe.state.unreachable()).toBe(true);
});

test('a profile returned by the first response becomes available and survives disconnection', async () => {
  // regression: friend-profile-empty-before-sync
  const probe = profileProbe();
  expect(probe.state.loading()).toBe(true);
  probe.setRows([
    {
      id: 'alice',
      username: markWritten('username', 'alice_plays'),
      avatar_config: 'avatar-alice',
      created_at: null,
      username_changed_at: null,
      account_kind: null,
    },
  ]);
  probe.subscriptions[0]?.resolve();
  await waitFor(() =>
    expect(storedText(probe.state.profile().username)).toBe('alice_plays')
  );
  expect(probe.state.profile().avatarConfig).toBe('avatar-alice');
  expect(probe.state.loading()).toBe(false);
  expect(probe.state.unavailable()).toBe(false);
  probe.setStatus({ online: false, lastError: 'Connection unavailable' });
  expect(probe.state.unreachable()).toBe(false);
  expect(storedText(probe.state.profile().username)).toBe('alice_plays');
});

// regression: friend-deleted-profile-explanation-lost
test('a synced tombstone identifies deletion without exposing the old identity', async () => {
  const probe = profileProbe();
  probe.setRows([
    {
      id: 'alice',
      username: markWritten('username', 'former_name'),
      avatar_config: 'former_avatar',
      created_at: null,
      username_changed_at: null,
      account_kind: null,
      deleted_at: '2026-11-07T00:00:00.000Z',
    },
  ]);
  expect(probe.state.deleted()).toBe(false);
  expect(probe.state.loading()).toBe(true);
  probe.subscriptions[0]?.resolve();
  await waitFor(() => expect(probe.state.deleted()).toBe(true));
  expect(probe.state.profile()).toEqual({
    userId: 'alice',
    username: markWritten('username', ''),
    avatarConfig: null,
  });
  probe.setRows([]);
  expect(probe.state.deleted()).toBe(false);
  expect(probe.state.unavailable()).toBe(true);
});

function readsThatTakeTime() {
  const bus = createTableChangeBus();
  const underWay: (() => void)[] = [];
  let stored: readonly ProfileData[] = [];
  const db = {
    ...fakeRowEngine(rowSource().watch, {}).db,
    query: <T extends Row>(query: Sql<T>): Promise<T[]> => {
      const rows = stored.filter((row) => query.values.includes(row.id));
      return new Promise((answer, fail) => {
        underWay.push(() => {
          if (isRowRecords<T>(rows)) answer(rows);
          else fail(new TypeError('stored rows must be records'));
        });
      });
    },
  };
  const { timers } = createHarnessClock();
  const { watch } = createSqlWatchRegistry({
    db,
    bus,
    timers,
    scheduleNotify: undefined,
  });
  return {
    watch,
    store: (rows: readonly ProfileData[]) => {
      stored = rows;
      bus.emit(['profile']);
    },
    finish: async () => {
      for (const answer of underWay.splice(0)) answer();
      await settled();
    },
  };
}

async function settled() {
  await new Promise((done) => setImmediate(done));
  flush();
}

// regression: profile-called-missing-while-its-rows-are-read
test('a profile that just arrived is not called missing while its rows are being read', async () => {
  const reads = readsThatTakeTime();
  const probe = profileProbe({}, reads.watch);
  await reads.finish();
  expect(probe.state.loading()).toBe(true);
  reads.store([
    {
      id: 'alice',
      username: markWritten('username', 'alice_plays'),
      avatar_config: 'avatar-alice',
      created_at: null,
      username_changed_at: null,
      account_kind: null,
    },
  ]);
  probe.subscriptions[0]?.resolve();
  await settled();
  expect(probe.state.unavailable()).toBe(false);
  expect(probe.state.loading()).toBe(true);
  await reads.finish();
  expect(storedText(probe.state.profile().username)).toBe('alice_plays');
  expect(probe.state.unavailable()).toBe(false);
  expect(probe.state.loading()).toBe(false);
});

// regression: profile-called-missing-while-its-rows-are-read
test('a profile the server does not have is called missing once the rows were read', async () => {
  const reads = readsThatTakeTime();
  const probe = profileProbe({}, reads.watch);
  await reads.finish();
  probe.subscriptions[0]?.resolve();
  await settled();
  await reads.finish();
  expect(probe.state.unavailable()).toBe(true);
  expect(probe.state.loading()).toBe(false);
});
