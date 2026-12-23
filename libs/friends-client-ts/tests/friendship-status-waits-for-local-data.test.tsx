import { afterEach, expect, test } from 'bun:test';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import { useFriendshipRelation } from '@libs/friends-client-ts/use-friendship-status';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeRowEngine, type Row } from './fake-sync-engine';

afterEach(cleanup);

const BOB = '5a59aace-737d-4a8b-a4c4-b5ff90ca743e';
const ALICE = '08ec5255-3ed5-4d8c-9ad9-bd183cb34448';

function slowFriendshipRead(row: Row) {
  let hydrated = false;
  let asked = false;
  const listeners = new Set<() => void>();
  const engine = fakeRowEngine(
    (query: Sql<Row>) => {
      if (query.values.includes(ALICE)) asked = true;
      return {
        getSnapshot: () => (hydrated ? [row] : []),
        getHydrated: () => hydrated,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    },
    {
      status: {
        getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, hasEverSynced: true }),
        subscribe: () => () => undefined,
      },
    }
  );
  const storage = new SecureStorageStore({
    getItem: async (key: string) =>
      key === LAST_LOCAL_ACCOUNT_ID_KEY ? BOB : null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  function Probe() {
    const relation = useFriendshipRelation(() => ALICE);
    return (
      <>
        <Observation testId="status">
          {relation.status() ?? 'unknown'}
        </Observation>
        <Observation testId="outgoing">
          {relation.outgoingRequestId() ?? 'none'}
        </Observation>
        <Observation testId="incoming">
          {relation.incomingRequestId() ?? 'none'}
        </Observation>
      </>
    );
  }
  render(() => (
    <SecureStorageStoreProvider value={storage}>
      <SyncEngineProvider value={engine}>
        <Probe />
      </SyncEngineProvider>
    </SecureStorageStoreProvider>
  ));
  return {
    asked: () => asked,
    answer: () => {
      hydrated = true;
      for (const listener of listeners) listener();
      flush();
    },
  };
}

test('a friendship is unknown, never none, until the local friendship read answers', async () => {
  const device = slowFriendshipRead({
    status: 'friends',
    incoming_request_id: null,
    outgoing_request_id: null,
  });
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.getByTestId('status').textContent).toBe('unknown');
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('status').textContent).toBe('friends')
  );
});

test('a pending outgoing request id arrives in the same local read as pending_outgoing', async () => {
  const device = slowFriendshipRead({
    status: 'pending_outgoing',
    incoming_request_id: null,
    outgoing_request_id: 'req-outgoing-1',
  });
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.getByTestId('status').textContent).toBe('unknown');
  expect(screen.getByTestId('outgoing').textContent).toBe('none');
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('status').textContent).toBe('pending_outgoing')
  );
  expect(screen.getByTestId('outgoing').textContent).toBe('req-outgoing-1');
});

test('a pending incoming request id arrives in the same local read as pending_incoming', async () => {
  const device = slowFriendshipRead({
    status: 'pending_incoming',
    incoming_request_id: 'req-incoming-1',
    outgoing_request_id: null,
  });
  await waitFor(() => expect(device.asked()).toBe(true));
  expect(screen.getByTestId('status').textContent).toBe('unknown');
  expect(screen.getByTestId('incoming').textContent).toBe('none');
  device.answer();
  await waitFor(() =>
    expect(screen.getByTestId('status').textContent).toBe('pending_incoming')
  );
  expect(screen.getByTestId('incoming').textContent).toBe('req-incoming-1');
});
