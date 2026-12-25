import { afterEach, expect, test } from 'bun:test';
import { LocalDbReadyProvider } from '@libs/app-env-client-ts/local-db-ready-context';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { LeaveSpaceModalProvider } from '@libs/spaces-client-ts/leave-space-modal-provider';
import { SpaceDockReservationProvider } from '@libs/spaces-client-ts/space-dock-reservation';
import { SpaceMiniplayer } from '@libs/spaces-client-ts/space-miniplayer';
import { SpaceOpenRoomsStoreProvider } from '@libs/spaces-client-ts/space-open-rooms-store';
import { StopSpaceModalProvider } from '@libs/spaces-client-ts/stop-space-modal-provider';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import {
  Application,
  Navigation,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  NavigationSession,
  TaskContext,
} from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
  watchRows,
} from './sync-engine-double';

afterEach(cleanup);

const USER_ID = '5a1e0000-0000-4000-8000-000000000001';
const SPACE_ID = '5bace000-0000-4000-8000-000000000001';
const LIVE_SPACES_KEY = asKeyword('spaces.prefs/had-live-spaces');
const LIVE_SPACES_VALUE = asKeyword('spaces.prefs/value');

function localRows(query: Sql<unknown>): readonly Record<string, unknown>[] {
  if (
    /FROM spaces_open_sessions\b/.test(query.sql) ||
    /JOIN spaces_open_sessions\b/.test(query.sql)
  ) {
    return [
      {
        id: SPACE_ID,
        host_member_id: USER_ID,
        host_account_id: null,
        stopped_at: null,
      },
    ];
  }
  if (/FROM spaces\b/.test(query.sql)) {
    return [
      {
        id: SPACE_ID,
        title: "CurlyWalrus256's space",
        host_id: null,
        host_member_id: USER_ID,
        host_account_id: null,
        stopped_at: null,
        ended_at: null,
      },
    ];
  }
  return [];
}

function createMiniplayerEngine() {
  return syncEngineDouble({
    watch: watchRows((query) => ({
      rows: () => localRows(query),
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
    mutationFeedback: () => answeredEmpty(),
    subscribeQuery: settledQuerySubscription,
    status: {
      getSnapshot: () => ({
        ...INITIAL_SYNC_STATUS,
        hasEverSynced: true,
        online: true,
      }),
      subscribe: () => () => undefined,
    },
  });
}

function MiniplayerShell(props: {
  readonly onRouter: (navigate: (href: string) => void) => void;
  readonly children: JSX.Element;
}): JSX.Element {
  function NavHook(): JSX.Element {
    const router = useRouter();
    props.onRouter((href) => router.replace(href));
    return null;
  }
  return (
    <NavigationSession history="memory">
      <StopSpaceModalProvider>
        <LeaveSpaceModalProvider>
          <SpaceDockReservationProvider>
            <NavHook />
            <Application
              navigation={null}
              status={null}
              account={null}
              notifications={null}
            >
              <Navigation
                scope="workspace"
                routes={[]}
                current={() => false}
                open={() => undefined}
                ongoing={<SpaceMiniplayer />}
              />
            </Application>
            {props.children}
          </SpaceDockReservationProvider>
        </LeaveSpaceModalProvider>
      </StopSpaceModalProvider>
    </NavigationSession>
  );
}

function mountMiniplayer(initialPath: string) {
  const time = createHarnessClock();
  const kv = new KvImplInMemory();
  const store = new SecureStorageStore({
    getItem: () => Promise.resolve(USER_ID),
    setItem: () => Promise.resolve(),
    deleteItem: () => Promise.resolve(),
  });
  const engine = createMiniplayerEngine();
  let navigate: (href: string) => void = () => undefined;
  const history = memoryHistory();
  history.set({ value: initialPath });
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => null },
      { path: '/profile', component: () => null },
    ],
  });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <KvProvider value={kv}>
        <TaskContext viewport={{ width: 414, height: 714 }}>
          <IdProvider createId={() => USER_ID} random={() => 0.5}>
            <SecureStorageStoreProvider value={store}>
              <LocalDbReadyProvider value={() => true}>
                <SyncEngineProvider value={engine}>
                  <ModerationProvider rules={shippedModerationRules()}>
                    <SpaceOpenRoomsStoreProvider>
                      <Router>
                        {(route) => (
                          <MiniplayerShell
                            onRouter={(fn) => {
                              navigate = fn;
                            }}
                          >
                            {route.children}
                          </MiniplayerShell>
                        )}
                      </Router>
                    </SpaceOpenRoomsStoreProvider>
                  </ModerationProvider>
                </SyncEngineProvider>
              </LocalDbReadyProvider>
            </SecureStorageStoreProvider>
          </IdProvider>
        </TaskContext>
      </KvProvider>
    </ClockProvider>
  ));
  return { kv, navigate: (href: string) => navigate(href) };
}

const miniplayerPill = (): Element | null =>
  document.querySelector(
    `[data-testid="${Handles.spaceMiniplayerOpen(SPACE_ID)}"]`
  );

test('SpaceMiniplayer hides on the Spaces lobby while keeping reservation state synced and shows on other tabs', async () => {
  const { kv, navigate } = mountMiniplayer('/');

  await waitFor(async () =>
    expect((await kv.get(LIVE_SPACES_KEY))?.[LIVE_SPACES_VALUE]).toBe(true)
  );
  expect(miniplayerPill()).toBeNull();

  navigate('/profile');
  flush();
  await waitFor(() => expect(miniplayerPill()).not.toBeNull());

  navigate('/');
  flush();
  await waitFor(() => expect(miniplayerPill()).toBeNull());
});
