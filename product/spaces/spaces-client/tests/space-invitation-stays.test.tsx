import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  INITIAL_SYNC_STATUS,
  type SyncEngineStatus,
  type SyncStatusListener,
} from '@platform/sync-engine-client/sync-status';
import { IdProvider } from '@platform/uuid-client/solid';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';
import { useSpaceInvitation } from '@product/spaces-client/space-join-prompt';
import { SpaceOpenRoomsStoreProvider } from '@product/spaces-client/space-open-rooms-store';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  answeredEmpty,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const HOST = '5a1e0000-0000-4000-8000-000000000001';
const VISITOR = '5a1e0000-0000-4000-8000-000000000003';
const SPACE = '5bace000-0000-4000-8000-000000000099';

function rowsOnDevice(query: Sql<unknown>): Record<string, unknown>[] {
  if (/FROM spaces AS s\s+INNER JOIN profile/.test(query.sql))
    return [{ username: 'avery' }];
  if (/FROM spaces\b/.test(query.sql))
    return [
      {
        id: SPACE,
        title: 'Friday game night',
        visibility: 'public',
        host_member_id: HOST,
      },
    ];
  if (/FROM profile\b/.test(query.sql) && query.values.includes(HOST))
    return [{ id: HOST, username: 'avery' }];
  return [];
}

function createStatus() {
  let now: SyncEngineStatus = {
    ...INITIAL_SYNC_STATUS,
    hasEverSynced: true,
    online: true,
  };
  const listeners = new Set<SyncStatusListener>();
  return {
    port: {
      getSnapshot: () => now,
      subscribe: (listener: SyncStatusListener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    fail: (lastError: string | null): void => {
      now = { ...now, lastError };
      for (const listener of [...listeners]) listener(now);
      flush();
    },
  };
}

const storeOfVisitor = () =>
  new SecureStorageStore({
    getItem: () => Promise.resolve(VISITOR),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });

type HostLink = ReturnType<Parameters<typeof useSpaceInvitation>[1]>;

async function openInvitation(link: HostLink = 'ready') {
  const status = createStatus();
  const [connection, setConnection] = createSignal<HostLink>(link);
  const hostAnswer = Promise.withResolvers<undefined>();
  const engine = syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => rowsOnDevice(query),
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: () => ({
      unsubscribe: () => undefined,
      waitForFirstSync: () => hostAnswer.promise,
    }),
    status: status.port,
  });
  const store = storeOfVisitor();
  const time = createHarnessClock();
  let invitation: ReturnType<typeof useSpaceInvitation> | undefined;
  function Page() {
    invitation = useSpaceInvitation(() => SPACE, connection);
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <IdProvider createId={() => VISITOR} random={() => 0.5}>
        <SecureStorageStoreProvider value={store}>
          <SyncEngineProvider value={engine}>
            <ModerationProvider rules={shippedModerationRules()}>
              <GamesRegistryProvider value={[]}>
                <SpaceOpenRoomsStoreProvider>
                  <Page />
                </SpaceOpenRoomsStoreProvider>
              </GamesRegistryProvider>
            </ModerationProvider>
          </SyncEngineProvider>
        </SecureStorageStoreProvider>
      </IdProvider>
    </ClockProvider>
  ));
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    flush();
  };
  await settle();
  return {
    shown: () => invitation?.()?.title ?? null,
    syncFails: () => status.fail('The server did not answer'),
    syncWorksAgain: () => status.fail(null),
    connects: (next: HostLink) => {
      setConnection(next);
      flush();
    },
    hostAnswers: async () => {
      hostAnswer.resolve(undefined);
      await settle();
    },
  };
}

test('an invitation is first shown once the server has answered for its host', async () => {
  const page = await openInvitation();
  expect(page.shown()).toBeNull();
  await page.hostAnswers();
  expect(page.shown()).toBe('Friday game night');
});

// regression: invitation-hidden-after-it-was-shown
test('an invitation shown while the server could not be asked stays when the next answer is on its way', async () => {
  const page = await openInvitation();
  page.syncFails();
  expect(page.shown()).toBe('Friday game night');
  page.syncWorksAgain();
  expect(page.shown()).toBe('Friday game night');
  await page.hostAnswers();
  expect(page.shown()).toBe('Friday game night');
});

// regression: invitation-shown-before-its-host-is-named
test('an invitation without its host is not kept from the time the connection was made', async () => {
  const page = await openInvitation('loading');
  expect(page.shown()).toBeNull();
  page.connects('ready');
  expect(page.shown()).toBeNull();
  await page.hostAnswers();
  expect(page.shown()).toBe('Friday game night');
});

test('an invitation is shown as far as it is known when the host cannot be asked', async () => {
  const page = await openInvitation('loading');
  page.connects('offline');
  expect(page.shown()).toBe('Friday game night');
  page.connects('ready');
  expect(page.shown()).toBe('Friday game night');
});
