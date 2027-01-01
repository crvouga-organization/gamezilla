import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppPreferences } from '@platform/design-system-client/application-host';
import { createSharedWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { TaskSession } from '@platform/ui-semantic-client/testing';
import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import type { AppSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import { composeSubClients } from '@product/app-module-client/compose-client';
import { composeSubs } from '@product/app-module-shared/compose';
import { AppInfrastructureProvider } from '@product/app-root-client/app-infrastructure-provider';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { EmbeddedAppProvider } from '@product/app-root-client/embedded-app-context';
import { LocalIdentityProvider } from '@product/app-root-client/identity-context';
import { clearLocalDatabaseReady } from '@product/app-root-client/local-db-boot-marker';
import { PerfRoot } from '@product/app-root-client/perf-root';
import { SyncEngineBoot } from '@product/app-root-client/sync-engine-boot';
import { SyncStatusRoot } from '@product/app-root-client/sync-status-context';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
  SIGNED_OUT_NOTICE_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { recordSignedOutNotice } from '@product/auth-shared/signed-out-notice';
import { Handles } from '@product/test-ids-shared/handles';
import { BrowserOpening } from '@product/ui-shell-client/opening';
import { createRouter, memoryHistory } from '@solidjs/router';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { authClientPortDouble } from './auth-client-port-double';
import { clientEnvDouble } from './client-env-double';
import { syncEngineDouble } from './sync-engine-double';

const engines: AppSyncEngine[] = [];
afterEach(async () => {
  cleanup();
  clearLocalDatabaseReady();
  for (const engine of engines.splice(0)) await engine.db.disconnect();
});

function readyEngine() {
  const rows = [{ id: 'google_enabled', value: 'true' }];
  const config = createSharedWatchRegistry(() => ({
    getSnapshot: () => rows,
    getHydrated: () => true,
    isCurrent: () => true,
    subscribe: () => () => undefined,
    close: () => undefined,
  }));
  const engine = syncEngineDouble({ watch: config.watch });
  engines.push(engine);
  return engine;
}

async function stalledGuest(
  options: {
    readonly browser?: boolean;
    readonly fromAccount?: boolean;
    readonly noNotice?: boolean;
    readonly email?: boolean;
  } = {}
) {
  const time = createHarnessClock();
  const serverDemand = createServerDemand();
  const hardReload = mock(() => {});
  const env = clientEnvDouble({
    ...time,
    serverDemand,
    hardReload,
    emailSignIn: options.email === true,
  });
  const store = env.secureStorage;
  await store.write(DEVICE_ID_KEY, '33333333-3333-4333-8333-333333333333');
  await store.write(
    LAST_LOCAL_ACCOUNT_ID_KEY,
    options.fromAccount ? 'alice' : 'guest'
  );
  await store.write(SESSION_TOKEN_KEY, options.fromAccount ? 'session' : null);
  if (!options.noNotice && !options.fromAccount)
    await recordSignedOutNotice(store, { unshared: null });
  const opening = Promise.withResolvers<AppSyncEngine>();
  const open = mock(({ userId }: { userId: string }) =>
    userId === 'alice' ? Promise.resolve(readyEngine()) : opening.promise
  );
  const pool = {
    getOrCreate: open,
    mutationRegistry: async () => ({}),
    peekReady: () => null,
    releaseAll: async () => undefined,
  };
  const app = {
    clients: composeSubClients([]),
    loadApp: async () => composeSubs([]),
  };
  const Router = createRouter({ routes: [], history: memoryHistory() });
  renderWithI18n(() => (
    <Router>
      {() => (
        <ClientEnvProvider env={env} syncEnginePool={pool}>
          <AppCompositionProvider value={app}>
            <AppInfrastructureProvider>
              <AuthClientProvider port={authClientPortDouble()}>
                <LocalIdentityProvider>
                  <EmbeddedAppProvider embedded={!options.browser}>
                    <AppPreferences
                      kv={env.kv}
                      motion={env.motion}
                      viewport={{ width: 320, height: 568 }}
                    >
                      <PerfRoot>
                        <TaskSession scope="application">
                          <ExampleContext subject="notifications">
                            <SyncStatusRoot>
                              <BrowserOpening
                                root={document.body}
                                timers={time.timers}
                                frames={env.frame}
                              >
                                <SyncEngineBoot>Game screen</SyncEngineBoot>
                              </BrowserOpening>
                            </SyncStatusRoot>
                          </ExampleContext>
                        </TaskSession>
                      </PerfRoot>
                    </AppPreferences>
                  </EmbeddedAppProvider>
                </LocalIdentityProvider>
              </AuthClientProvider>
            </AppInfrastructureProvider>
          </AppCompositionProvider>
        </ClientEnvProvider>
      )}
    </Router>
  ));
  flush();
  return { time, store, open, opening, hardReload, serverDemand };
}

// regression: involuntary-sign-out-silent
test('a blocked guest database cannot hide the warning or sign-in action', async () => {
  const { time, store, open, serverDemand } = await stalledGuest({
    email: true,
  });
  time.clock.advance(150_000);
  flush();
  await screen.findByRole('button', { name: 'Reload app' });
  expect(open).toHaveBeenCalledTimes(1);
  expect(serverDemand.isNeeded()).toBe(false);
  expect(screen.queryByText('Game screen')).toBeNull();
  expect(await screen.findByTestId(Handles.signedOutNotice)).toHaveAttribute(
    'data-unshared',
    'unknown'
  );
  expect(
    within(screen.getByTestId(Handles.signedOutNotice)).getByRole('alert')
  ).toHaveTextContent(/signed out/i);
  const action = screen.getByRole('button', { name: 'Sign in' });
  action.focus();
  fireEvent.click(action);
  await screen.findByTestId(Handles.authMethodEmail);
  const dialog = screen.getByRole('dialog', { name: 'Sign in' });
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(serverDemand.isNeeded()).toBe(true);
  fireEvent.click(screen.getByTestId(Handles.authModalClose));
  await waitFor(() => expect(action).toHaveFocus());
  expect(store.getValue(SIGNED_OUT_NOTICE_KEY)).not.toBeNull();
});

test('a guest can start signing in before the database opens and finish choosing afterwards', async () => {
  const { store, opening, open } = await stalledGuest({ fromAccount: true });
  await screen.findByText('Game screen');
  await recordSignedOutNotice(store, { unshared: 0 });
  expect(screen.queryByTestId(Handles.signedOutNotice)).toBeNull();
  await store.write(SESSION_TOKEN_KEY, null);
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, 'guest');
  const warning = await screen.findByTestId(Handles.signedOutNotice);
  expect(warning).toHaveAttribute('data-unshared', 'none');
  expect(screen.queryByText('Game screen')).toBeNull();
  fireEvent.click(within(warning).getByRole('button', { name: 'Sign in' }));
  const google = await screen.findByTestId(Handles.authMethodGoogle);
  expect(screen.queryByTestId(Handles.authMethodApple)).toBeNull();
  expect(screen.queryByTestId(Handles.authMethodEmail)).toBeNull();
  const guest = readyEngine();
  const connect = mock(async () => {});
  opening.resolve({ ...guest, connect });
  await waitFor(() => expect(connect).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId(Handles.authMethodGoogle)).toBe(google);
  fireEvent.click(screen.getByTestId(Handles.authModalClose));
  await screen.findByText('Game screen');
  expect(screen.getAllByTestId(Handles.signedOutNotice)).toHaveLength(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(open).toHaveBeenCalledTimes(2);
});

test('the browser takes down the startup shell to reveal the warning before the database opens', async () => {
  const shell = document.createElement('div');
  shell.dataset['startupShell'] = '';
  document.body.append(shell);
  try {
    const { time, open } = await stalledGuest({ browser: true });
    await screen.findByTestId(Handles.signedOutNotice);
    time.clock.advance(0);
    flush();
    expect(shell.isConnected).toBe(false);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(screen.queryByText('Game screen')).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    shell.remove();
  }
});

test('a browser can dismiss the warning once even if opening fails', async () => {
  const { store, opening, hardReload } = await stalledGuest({ browser: true });
  await screen.findByTestId(Handles.signedOutNotice);
  expect(screen.queryByText('Game screen')).toBeNull();
  opening.reject(new Error('unavailable'));
  const reload = await screen.findByRole('button', { name: 'Reload app' });
  expect(
    screen.queryByText(/everything saved on this device is kept/i)
  ).toBeNull();
  fireEvent.click(reload);
  expect(hardReload).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  await waitFor(() => expect(store.getValue(SIGNED_OUT_NOTICE_KEY)).toBeNull());
  await waitFor(() =>
    expect(screen.queryByTestId(Handles.signedOutNotice)).toBeNull()
  );
  await screen.findByRole('button', { name: 'Reload app' });
});

test('a cold start only offers methods the device knows it can use', async () => {
  const { time, store } = await stalledGuest();
  await screen.findByTestId(Handles.signedOutNotice);
  time.clock.advance(150_000);
  flush();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sign in' });
  expect(dialog).toHaveTextContent(/reload the app to try again/i);
  expect(dialog).not.toHaveTextContent(/keep playing as a guest/i);
  expect(screen.queryByTestId(Handles.authMethodGoogle)).toBeNull();
  expect(screen.queryByTestId(Handles.authMethodApple)).toBeNull();
  expect(screen.queryByTestId(Handles.authMethodEmail)).toBeNull();
  await store.write(SESSION_TOKEN_KEY, 'replacement');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByTestId(Handles.signedOutNotice)).toBeNull();
});

test('ordinary loading and a stalled launch without a notice stay quiet', async () => {
  const { time, serverDemand, open } = await stalledGuest({ noNotice: true });
  expect(screen.queryByTestId(Handles.signedOutNotice)).toBeNull();
  time.clock.advance(150_000);
  flush();
  await screen.findByRole('button', { name: 'Reload app' });
  expect(screen.queryByTestId(Handles.signedOutNotice)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  expect(serverDemand.isNeeded()).toBe(false);
  expect(open).toHaveBeenCalledTimes(1);
});
