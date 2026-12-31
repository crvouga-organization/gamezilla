import { afterEach, beforeAll, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import { AUTH_SESSION_INITIAL } from '@platform/sign-in-shared/auth-session-state';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProviderCore } from '@product/auth-client/auth-modals-context';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { HostingAccount } from '@product/spaces-client/hosting-invite';
import { LeaveSpaceModalProvider } from '@product/spaces-client/leave-space-modal-provider';
import { SpacesScreen } from '@product/spaces-client/spaces-screen';
import { StopSpaceModalProvider } from '@product/spaces-client/stop-space-modal-provider';
import { preloadStartSpaceMutation } from '@product/spaces-client/use-start-space';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  answeredEmpty,
  settledQuerySubscription,
  syncEngineDouble,
} from './sync-engine-double';

beforeAll(preloadStartSpaceMutation);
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
                        recoveryCodeDialog={() => null}
                        usePasskeyLabel={() => () => ''}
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
    await flushAsync();
  };

  return { mutations, paintThenRun, unmount: view.unmount };
}

const MOST_TURNS_BEFORE_IT_SETTLES = 100;

async function flushAsync(): Promise<void> {
  for (let i = 0; i < MOST_TURNS_BEFORE_IT_SETTLES; i += 1) {
    await Promise.resolve();
  }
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
