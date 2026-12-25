import { afterEach, expect, test } from 'bun:test';
import {
  DeferredFallback,
  deferredComponent,
} from '@platform/async-client/deferred-component';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskHistory } from '@platform/ui-semantic-client/testing';
import {
  AccountDevicesLoading,
  AccountLoading,
} from '@product/app-root-client/account-route-loading';
import { BootLoadingShell } from '@product/app-root-client/boot-loading-shell';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createComponent } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

function pendingScreen() {
  let arrive: () => void = () => undefined;
  const Loaded = (): JSX.Element => <Observation>Account loaded</Observation>;
  const load = () =>
    new Promise<{ readonly default: typeof Loaded }>((resolve) => {
      arrive = () => resolve({ default: Loaded });
    });
  return { load, arrive: () => arrive() };
}

test('an account screen whose code has not arrived keeps its title and Back', async () => {
  const pending = pendingScreen();
  const Account = deferredComponent(pending.load, {
    fallback: () => createComponent(AccountLoading, {}),
  });
  renderChrome(() => (
    <DeferredFallback value={() => <BootLoadingShell />}>
      <Account />
    </DeferredFallback>
  ));
  expect(screen.getByRole('heading', { name: 'Account' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  expect(screen.queryByText('Account loaded')).toBeNull();
  pending.arrive();
  await waitFor(() => expect(screen.getByText('Account loaded')).toBeTruthy());
});

test('a nested account screen offers Back while it loads', () => {
  renderChrome(() => <AccountDevicesLoading />);
  expect(screen.getByRole('heading', { name: 'Devices' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
});

test('an account screen says what it is loading while its code arrives', () => {
  renderChrome(() => <AccountDevicesLoading />);
  expect(screen.getByText('Loading your devices…')).toBeTruthy();
});

// regression: account-loading-screen-id-builds-text-on-read
test('a nested account screen that arrives replaces its loading view cleanly', async () => {
  const pending = pendingScreen();
  const Devices = deferredComponent(pending.load, {
    fallback: () => createComponent(AccountDevicesLoading, {}),
  });
  renderChrome(() => (
    <TaskHistory>
      <DeferredFallback value={() => <BootLoadingShell />}>
        <Devices />
      </DeferredFallback>
    </TaskHistory>
  ));
  expect(screen.getByRole('heading', { name: 'Devices' })).toBeTruthy();
  pending.arrive();
  await waitFor(() => expect(screen.getByText('Account loaded')).toBeTruthy());
  expect(screen.queryByRole('heading', { name: 'Devices' })).toBeNull();
});
