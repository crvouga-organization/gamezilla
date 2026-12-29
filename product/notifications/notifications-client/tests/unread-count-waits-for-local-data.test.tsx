import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import { Observation } from '@platform/ui-evidence-client/testing';
import { NotificationsProviderRegistry } from '@product/notifications-client/notifications-provider-registry';
import { useNotifications } from '@product/notifications-client/use-notifications';
import { useNotificationsUnreadCount } from '@product/notifications-client/use-notifications-unread-count';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

function unusedMember(): never {
  throw new Error('sync engine member is not used by this test');
}

function unusedDb(): SyncEngine['db'] {
  const client: SyncEngine['db'] = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
    transaction: (body) => body(client),
    prepare: unusedMember,
  };
  return client;
}

function unusedEngine(): SyncEngine {
  return {
    db: unusedDb(),
    watch: unusedMember,
    openQuery: unusedMember,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: unusedMember,
    subscribeQueries: unusedMember,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, hasEverSynced: true }),
      subscribe: () => () => undefined,
    },
    mutationOutcome: unusedMember,
    mutationFeedback: unusedMember,
    listRejections: unusedMember,
    unheardRefusals: unusedMember,
    pendingMutationCount: unusedMember,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unusedMember,
    blobs: { put: unusedMember },
    cancelUnacceptedMutation: unusedMember,
    registerMutationDrain: unusedMember,
  };
}

function slowLocalDatabase() {
  let hydrated = false;
  let rows: readonly Record<string, unknown>[] = [];
  let asked = false;
  const listeners = new Set<() => void>();
  const engine: SyncEngine = Object.assign(unusedEngine(), {
    watch: () => {
      asked = true;
      return {
        getSnapshot: () => rows,
        getHydrated: () => hydrated,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    },
  });
  return {
    engine,
    asked: () => asked,
    answer: (next: readonly Record<string, unknown>[]) => {
      rows = next;
      hydrated = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

function Probe() {
  const count = useNotificationsUnreadCount();
  return (
    <Observation testId="count">
      {count() === null ? 'unknown' : 'known'}
    </Observation>
  );
}

function mountInbox(Reader: () => ReturnType<typeof Probe>) {
  const device = slowLocalDatabase();
  const time = createHarnessClock();
  const storage = new SecureStorageStore({
    getItem: async () => null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SecureStorageStoreProvider value={storage}>
        <SyncEngineProvider value={device.engine}>
          <NotificationsProviderRegistry userId="person-1">
            <Reader />
          </NotificationsProviderRegistry>
        </SyncEngineProvider>
      </SecureStorageStoreProvider>
    </ClockProvider>
  ));
  return device;
}

test('the unread count is unknown, never zero, until the local inbox answers', async () => {
  const device = mountInbox(Probe);
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.getByTestId('count').textContent).toBe('unknown');
  device.answer([{ count: 3 }]);
  await waitFor(() =>
    expect(screen.getByTestId('count').textContent).toBe('known')
  );
});

test('marking one notification read only decodes the changed row', () => {
  let inbox: ReturnType<typeof useNotifications> | undefined;
  const device = mountInbox(() => {
    inbox = useNotifications();
    return null;
  });
  if (!inbox) throw new Error('Inbox did not mount');
  const rows = Array.from({ length: 256 }, (_, i) => ({
    id: String(i),
    created_at: '2024-01-01T00:00:00Z',
    payload: JSON.stringify({ index: i }),
    read_at: null,
  }));
  device.answer(rows);
  const before = inbox.interactions();
  expect(before).toHaveLength(256);
  expect(before[129]?.isUnread).toBe(true);
  device.answer(
    rows.map((row, i) =>
      i === 129 ? { ...row, read_at: '2024-01-02T00:00:00Z' } : row
    )
  );
  const after = inbox.interactions();
  expect(after[129]?.isUnread).toBe(false);
  expect(after[129]?.payload).toEqual({ index: 129 });
  expect(inbox.sections()[0]?.items[129]).toBe(after[129]);
  expect(after.filter((item, i) => item !== before[i]).length).toBe(1);
});
