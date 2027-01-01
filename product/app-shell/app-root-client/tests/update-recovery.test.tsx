import { afterEach, expect, mock, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { AppUpdateRequiredBanner } from '@product/app-root-client/app-update-required';
import { CrashScreen } from '@product/app-root-client/crash-screen';
import {
  BOOT_SYNC_STATUS,
  SyncStatusLiveBridge,
  SyncStatusRoot,
} from '@product/app-root-client/sync-status-context';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { clientEnvDouble } from './client-env-double';

const original = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
afterEach(() => {
  cleanup();
  if (original) Object.defineProperty(navigator, 'serviceWorker', original);
  else Reflect.deleteProperty(navigator, 'serviceWorker');
});

function mount(
  getRegistration: () => Promise<unknown>,
  mode: 'update' | 'temporary' | 'temporary-update' | Error = 'update'
) {
  const time = createHarnessClock();
  const reload = mock(() => undefined);
  const env = clientEnvDouble({ ...time, hardReload: reload });
  const pool = createAppSyncEnginePool({ loadMutations: async () => ({}) });
  const host = Object.assign(new EventTarget(), {
    controller: { scriptURL: 'https://example.org/offline-play.js' },
    getRegistration,
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: host,
  });
  const status = {
    ...BOOT_SYNC_STATUS,
    upgradeRequired: mode === 'update' || mode === 'temporary-update',
  };
  renderWithI18n(() => (
    <ClientEnvProvider env={env} syncEnginePool={pool}>
      <TaskContext scope="application">
        <ExampleContext subject="notifications">
          <SyncStatusRoot>
            <SyncStatusLiveBridge status={() => status}>
              {mode instanceof Error ? (
                <CrashScreen
                  error={mode}
                  reset={() => undefined}
                  goToSpaces={() => undefined}
                  copyError={async () => undefined}
                />
              ) : (
                <AppUpdateRequiredBanner
                  temporaryStorage={
                    mode === 'temporary' || mode === 'temporary-update'
                  }
                />
              )}
            </SyncStatusLiveBridge>
          </SyncStatusRoot>
        </ExampleContext>
      </TaskContext>
    </ClientEnvProvider>
  ));
  return {
    host,
    reload,
    advance: (ms: number) => {
      time.clock.advance(ms);
      flush();
    },
  };
}

const active = { scriptURL: 'https://example.org/offline-play.js' };
const click = async (name: string) => {
  const button = await screen.findByRole('button', { name });
  fireEvent.click(button);
  flush();
};

test('an update refused by the server explains how to retry without reloading', async () => {
  let attempts = 0;
  const app = mount(async () => ({
    active,
    update: async () => {
      if (++attempts === 1) throw new Error('HTTP 503 Service Unavailable');
    },
  }));
  await click('Update');
  await screen.findByText('Couldn’t update the app');
  expect(screen.getByText(/Check your connection/)).toBeTruthy();
  expect(document.body.textContent).not.toContain('503');
  expect(app.reload).not.toHaveBeenCalled();
  await click('Try again');
  await waitFor(() => expect(app.reload).toHaveBeenCalledTimes(1));
});

test('an update that stops installing gives back control and ignores a late activation', async () => {
  const installing = Object.assign(new EventTarget(), {
    state: 'installing',
    postMessage: mock(),
  });
  const registration = mock(async () => ({ active, installing }));
  const app = mount(registration);
  const button = await screen.findByRole('button', { name: 'Update' });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByText('Getting the update');
  expect(screen.queryByRole('button', { name: 'Update' })).toBeNull();
  expect(registration).toHaveBeenCalledTimes(1);
  app.advance(15_000);
  await screen.findByText('Couldn’t update the app');
  installing.state = 'installed';
  installing.dispatchEvent(new Event('statechange'));
  app.host.dispatchEvent(new Event('controllerchange'));
  expect(installing.postMessage).not.toHaveBeenCalled();
  expect(app.reload).not.toHaveBeenCalled();
});

test('a discarded update offers another try immediately', async () => {
  const installing = Object.assign(new EventTarget(), { state: 'installing' });
  const app = mount(async () => ({ active, installing }));
  await click('Update');
  installing.state = 'redundant';
  installing.dispatchEvent(new Event('statechange'));
  await screen.findByRole('button', { name: 'Try again' });
  expect(app.reload).not.toHaveBeenCalled();
});

test('dismissing the update prevents a later controller change from reloading play', async () => {
  const waiting = Object.assign(new EventTarget(), {
    state: 'installed',
    scriptURL: active.scriptURL,
    postMessage: mock(),
  });
  const app = mount(async () => ({ active, waiting }));
  await click('Update');
  await waitFor(() =>
    expect(waiting.postMessage).toHaveBeenCalledWith('apply-game-update')
  );
  await click('Dismiss');
  app.host.controller = waiting;
  app.host.dispatchEvent(new Event('controllerchange'));
  await Promise.resolve();
  expect(app.reload).not.toHaveBeenCalled();
});

test('when the device cannot save, closing the tab still warns after the notice is dismissed', async () => {
  const WindowEvent = eventConstructor(window);
  const leave = () =>
    window.dispatchEvent(new WindowEvent('beforeunload', { cancelable: true }));
  mount(async () => undefined, 'temporary');
  expect(leave()).toBe(false);
  await screen.findByText('This device can’t save your progress');
  expect(screen.getByText(/Keep this tab open/)).toBeTruthy();
  await click('Dismiss');
  expect(leave()).toBe(false);
  cleanup();
  expect(leave()).toBe(true);
});

test('a stalled reload on a broken screen leaves a way back to Spaces', async () => {
  const stalled = Promise.withResolvers<undefined>();
  const app = mount(
    () => stalled.promise,
    new TypeError(
      'Failed to fetch dynamically imported module: /assets/game.js'
    )
  );
  await click('Reload app');
  const pending = screen.getByRole('button', { busy: true });
  expect(pending).toBeDisabled();
  expect(screen.getByText(/Checking for an update/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Go to Spaces' })).toBeEnabled();
  app.advance(15_000);
  await screen.findByText(/Couldn’t reload the app/);
  expect(screen.getByRole('button', { name: 'Reload app' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Go to Spaces' })).toBeEnabled();
  stalled.resolve(undefined);
  await Promise.resolve();
  expect(app.reload).not.toHaveBeenCalled();
  await click('Reload app');
  await waitFor(() => expect(app.reload).toHaveBeenCalledTimes(1));
});

test('closing More help keeps a failed fallback reload visible and retry available', async () => {
  const stalled = Promise.withResolvers<undefined>();
  const app = mount(() => stalled.promise, new Error('Screen failed'));
  await click('More help');
  await click('Reload app');
  expect(screen.getByRole('button', { name: 'Reload app' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await click('More help');
  app.advance(15_000);
  await screen.findByText(/Couldn’t reload the app/);
  expect(screen.queryByRole('button', { name: 'Reload app' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Go to Spaces' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await click('More help');
  expect(screen.getByRole('button', { name: 'Reload app' })).toBeEnabled();
  stalled.resolve(undefined);
  await Promise.resolve();
  expect(app.reload).not.toHaveBeenCalled();
});

test('only the selected update can reload the game, once', async () => {
  const waiting = Object.assign(new EventTarget(), {
    state: 'installed',
    scriptURL: active.scriptURL,
    postMessage: mock(),
  });
  const app = mount(async () => ({ active, waiting }));
  await click('Update');
  await waitFor(() => expect(waiting.postMessage).toHaveBeenCalledTimes(1));
  app.host.dispatchEvent(new Event('controllerchange'));
  await Promise.resolve();
  expect(app.reload).not.toHaveBeenCalled();
  app.host.controller = waiting;
  app.host.dispatchEvent(new Event('controllerchange'));
  await waitFor(() => expect(app.reload).toHaveBeenCalledTimes(1));
  app.host.dispatchEvent(new Event('controllerchange'));
  app.advance(15_000);
  expect(app.reload).toHaveBeenCalledTimes(1);
});

test('a required update warns about unsaved changes in temporary storage', async () => {
  const registration = mock(async () => undefined);
  const app = mount(registration, 'temporary-update');
  await screen.findByText(/Updating loses changes/);
  expect(screen.queryByText(/saved games will be here/)).toBeNull();
  await click('Dismiss');
  await screen.findByText('This device can’t save your progress');
  expect(registration).not.toHaveBeenCalled();
  expect(app.reload).not.toHaveBeenCalled();
});

test('a worker that never takes over times out and cannot interrupt a retry', async () => {
  const waiting = Object.assign(new EventTarget(), {
    state: 'installed',
    scriptURL: active.scriptURL,
    postMessage: mock(),
  });
  const retry = Promise.withResolvers<undefined>();
  let calls = 0;
  const app = mount(async () =>
    ++calls === 1 ? { active, waiting } : retry.promise
  );
  await click('Update');
  await waitFor(() => expect(waiting.postMessage).toHaveBeenCalledTimes(1));
  app.advance(15_000);
  await click('Try again');
  app.host.controller = waiting;
  app.host.dispatchEvent(new Event('controllerchange'));
  await Promise.resolve();
  expect(app.reload).not.toHaveBeenCalled();
  retry.resolve(undefined);
  await waitFor(() => expect(app.reload).toHaveBeenCalledTimes(1));
});
