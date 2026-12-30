import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { MutationStatus } from '@platform/sync-engine-snapshots-client/mutation-status';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { RecommendedFriendsView } from '@product/friends-client/recommended-friends-section';
import { SearchFriendResultRow } from '@product/friends-client/search-friend-result-row';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { markWritten } from '@product/moderation-shared/user-written';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeRowEngine } from './fake-sync-engine';

afterEach(cleanup);

const PERSON = {
  userId: '5a59aace-737d-4a8b-a4c4-b5ff90ca743e',
  username: markWritten('username', 'morgan'),
  avatarConfig: null,
  distanceKm: null,
  mutualFriendsCount: 0,
  score: 1,
  reasons: [],
};
const REQUEST = 'request-for-morgan';
const router = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function localRequest() {
  let status: MutationStatus | null | undefined;
  const listeners = new Set<() => void>();
  const engine = fakeRowEngine(
    () => ({
      getSnapshot: () => [
        {
          status: 'pending_outgoing',
          outgoing_request_id: REQUEST,
          incoming_request_id: null,
        },
      ],
      getHydrated: () => true,
      subscribe: () => () => undefined,
    }),
    {
      status: {
        getSnapshot: () => ({
          ...INITIAL_SYNC_STATUS,
          online: false,
          hasEverSynced: true,
        }),
        subscribe: () => () => undefined,
      },
      mutationFeedback: (name, scope) => {
        expect(name).toBe('sendFriendRequest');
        expect(scope?.['requestId']).toBe(REQUEST);
        return {
          getSnapshot: () =>
            status
              ? [
                  {
                    status,
                    mutationId: 'queued-send',
                    rejectionId: null,
                    code: null,
                    message: null,
                  },
                ]
              : [],
          getHydrated: () => status !== undefined,
          subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        };
      },
    }
  );
  const set = (next: MutationStatus | null) => {
    status = next;
    for (const notify of listeners) notify();
    flush();
  };
  return { engine, set };
}

function renderRows() {
  const { clock, timers } = createHarnessClock();
  const { engine, set } = localRequest();
  const storage = new SecureStorageStore({
    getItem: async (key) =>
      key === LAST_LOCAL_ACCOUNT_ID_KEY
        ? '08ec5255-3ed5-4d8c-9ad9-bd183cb34448'
        : null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const client = {
    query: async () => [],
    mutate: async () => {
      throw new Error('No mutation expected');
    },
    drain: async () => undefined,
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext
        scope="content"
        viewport={{ width: 390, height: 844 }}
        destination={router}
      >
        <SecureStorageStoreProvider value={storage}>
          <SyncEngineProvider value={engine}>
            <MutationClientContext value={client}>
              <IdProvider createId={() => REQUEST} random={() => 0.5}>
                <ModerationProvider rules={shippedModerationRules()}>
                  <SearchFriendResultRow user={PERSON} query="mor" />
                  <RecommendedFriendsView
                    people={[PERSON]}
                    sentIds={new Set([PERSON.userId])}
                    requestIdFor={() => REQUEST}
                    onOpen={() => undefined}
                    onAdd={() => undefined}
                  />
                </ModerationProvider>
              </IdProvider>
            </MutationClientContext>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return set;
}

test('cached search and suggestions wait for confirmation of that request before reporting it sent', async () => {
  const set = renderRows();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /Cancel request to @morgan/ })
    ).toBeEnabled()
  );
  const cancel = screen.getByRole('button', { name: /Cancel request/ });
  expect(screen.queryAllByText('Request sent')).toHaveLength(0);
  expect(screen.getAllByText('Request pending')).toHaveLength(2);
  set(null);
  expect(screen.getAllByText('Request pending')).toHaveLength(2);
  set('pending');
  expect(screen.getAllByText('Request pending')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /Add friend/ })).toBeNull();
  set('confirmed');
  expect(screen.getAllByText('Request sent')).toHaveLength(2);
  expect(screen.getByRole('button', { name: /Cancel request/ })).toBe(cancel);
});

test('a refused request never appears sent while the cached rows are updated', async () => {
  const set = renderRows();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Cancel request/ })).toBeEnabled()
  );
  set('rejected');
  expect(screen.queryAllByText('Request sent')).toHaveLength(0);
  expect(screen.getAllByText('Friend request not sent.')).toHaveLength(2);
});
