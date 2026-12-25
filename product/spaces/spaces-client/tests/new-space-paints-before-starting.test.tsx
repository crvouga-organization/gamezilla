import { afterEach, expect, test } from 'bun:test';
import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { AuthModalsProviderCore } from '@libs/auth-client-ts/auth-modals-context';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { HostingAccount } from '@libs/spaces-client-ts/hosting-invite';
import { LeaveSpaceModalProvider } from '@libs/spaces-client-ts/leave-space-modal-provider';
import { SpacesScreen } from '@libs/spaces-client-ts/spaces-screen';
import { StopSpaceModalProvider } from '@libs/spaces-client-ts/stop-space-modal-provider';
import '@libs/spaces-shared-ts/start-space-mutation';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@pkgs/auth-root-shared-ts/auth-session-state';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { SecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { Journey } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
} from './sync-engine-double';

afterEach(cleanup);

const ME = '0b8f6c52-6a0b-4d9e-9c3e-2f1f5d0a7c11';

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

function fakeAuthPort(): AuthClientPort {
  const unused = (): never => {
    throw new Error('auth is not used by this test');
  };
  return {
    provider: 'better-auth',
    session: {
      getSnapshot: () => AUTH_SESSION_INITIAL,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
    signIn: unused,
    requestEmailLink: unused,
    signInWithEmailLink: unused,
    signOut: unused,
    signOutEverywhere: unused,
    listIdentities: unused,
    prepareLink: unused,
    linkProvider: unused,
    unlinkProvider: unused,
    createSeparateAccount: unused,
    getFreshToken: unused,
  };
}

function createLobbyEnvironment(mutations: string[]) {
  const mutationClient: MutationClient = {
    query: async () => [],
    drain: async () => undefined,
    mutate: async (mutation) => {
      mutations.push(mutation.name);
      return { ok: true, mutationId: 'mut-1' };
    },
  };
  const engine = syncEngineDouble({
    watch: () => answeredEmpty(),
    subscribeQuery: () => settledQuerySubscription(),
    subscribeQueries: () => ({
      ready: Promise.resolve(true),
      unsubscribe: () => undefined,
    }),
    unheardRefusals: () => answeredEmpty(),
  });
  const stored: Record<string, string> = {
    [LAST_LOCAL_ACCOUNT_ID_KEY]: ME,
    [SESSION_TOKEN_KEY]: 'session-token',
  };
  const storage = new SecureStorageStore({
    getItem: async (key: string) => stored[key] ?? null,
    setItem: async () => undefined,
    deleteItem: async () => undefined,
  });
  const Router = createRouter({
    history: memoryHistory(),
    routes: [
      { path: '/', component: () => <SpacesScreen /> },
      { path: '/space/:spaceId', component: () => null },
    ],
  });
  return { mutationClient, engine, storage, Router };
}

function mountSpacesScreen(options: { readonly synchronized?: boolean } = {}) {
  const { clock, timers } = createHarnessClock();
  const painted = paintedScreen();
  const mutations: string[] = [];
  const env = createLobbyEnvironment(mutations);
  const frame = options.synchronized === false ? undefined : painted.port;
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <ClockProvider clock={clock} timers={timers} frame={frame}>
        <SecureStorageStoreProvider value={env.storage}>
          <AuthClientProvider port={fakeAuthPort()}>
            <IdProvider createId={() => 'space-1'} random={() => 0.5}>
              <MutationClientContext value={env.mutationClient}>
                <SyncEngineProvider value={env.engine}>
                  <LoggerProvider value={createNoopLogger()}>
                    <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
                      <AuthModalsProviderCore
                        signInModal={() => null}
                        signOutModal={() => null}
                      >
                        <env.Router>
                          {(page) => (
                            <Journey history="local">
                              <HostingAccount>
                                <StopSpaceModalProvider>
                                  <LeaveSpaceModalProvider>
                                    {page.children}
                                  </LeaveSpaceModalProvider>
                                </StopSpaceModalProvider>
                              </HostingAccount>
                            </Journey>
                          )}
                        </env.Router>
                      </AuthModalsProviderCore>
                    </ConfigServiceProvider>
                  </LoggerProvider>
                </SyncEngineProvider>
              </MutationClientContext>
            </IdProvider>
          </AuthClientProvider>
        </SecureStorageStoreProvider>
      </ClockProvider>
    </TaskContext>
  ));
  flush();

  const paintThenRun = async () => {
    painted.paint();
    clock.advance(0);
    flush();
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  };

  return { mutations, paintThenRun, unmount: view.unmount };
}

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  flush();
}

test('tapping New space paints before starting the space mutation', async () => {
  const rig = mountSpacesScreen();
  const button = screen.getByTestId(Handles.spaceStart);

  fireEvent.click(button);
  flush();
  await flushAsync();

  expect(rig.mutations).toEqual([]);

  await rig.paintThenRun();
  await flushAsync();

  expect(rig.mutations).toEqual(['startSpace']);
});

test('leaving the lobby before paint cancels a deferred New space start', async () => {
  const rig = mountSpacesScreen();
  fireEvent.click(screen.getByTestId(Handles.spaceStart));
  flush();

  rig.unmount();
  await rig.paintThenRun();
  await flushAsync();

  expect(rig.mutations).toEqual([]);
});

test('New space starts at once where no frame port is synchronized with paint', async () => {
  const rig = mountSpacesScreen({ synchronized: false });
  fireEvent.click(screen.getByTestId(Handles.spaceStart));
  flush();
  await flushAsync();

  expect(rig.mutations).toEqual(['startSpace']);
});

test('SpacesScreen paints the directory header and action before mounting the lobby list', async () => {
  const rig = mountSpacesScreen();
  await flushAsync();
  expect(screen.getByTestId(Handles.spaceStart)).toBeTruthy();
  expect(screen.queryByTestId(Handles.spacesListReady)).toBeNull();
  expect(screen.queryByText('Loading your spaces…')).toBeNull();

  await rig.paintThenRun();
  await flushAsync();
  expect(screen.getByTestId(Handles.spacesListReady)).toBeTruthy();

  rig.unmount();
  const unsynced = mountSpacesScreen({ synchronized: false });
  await flushAsync();
  expect(screen.getByTestId(Handles.spacesListReady)).toBeTruthy();
  unsynced.unmount();
});
