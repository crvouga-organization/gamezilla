import { afterEach, expect, mock, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { labelInName } from '@platform/a11y-shared/name-rules';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import { GlobalMenuIdentityRoot } from '@product/app-env-client/global-menu-identity-context';
import { AppHeaderGlobalMenu } from '@product/app-root-client/app-header-global-menu';
import { AppHeaderGlobalMenuView } from '@product/app-root-client/app-header-global-menu-view';
import { DevicePortsProvider } from '@product/app-root-client/device-ports-context';
import { OfflinePreferenceProvider } from '@product/app-root-client/offline-preference';
import { waitsForOpening } from '@product/app-root-client/opening-route';
import { SyncStatusRoot } from '@product/app-root-client/sync-status-context';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

test('in the app bar the trigger is the face alone, named as the account menu', () => {
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={{
        usernameLabel: '@avery',
        email: 'avery@example.test',
        avatar: null,
      }}
      connectivity="online"
      onNavigate={() => undefined}
    />
  ));
  expect(screen.queryByText('@avery')).toBeNull();
  expect(screen.getByRole('button', { name: 'Account menu' })).toBeTruthy();
  expect(auditTree(document.body, [labelInName]).map(formatFailure)).toEqual(
    []
  );
});

test('the account menu mutes and unmutes sound in place', () => {
  const navigate = mock();
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={{ usernameLabel: '@avery', email: null, avatar: null }}
      connectivity="online"
      onNavigate={navigate}
    />
  ));
  const trigger = screen.getByRole('button', { name: 'Account menu' });
  for (const action of ['Mute sound', 'Unmute sound']) {
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: action }));
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  }
  fireEvent.click(trigger);
  expect(screen.getByRole('menuitem', { name: 'Mute sound' })).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
});

test('a guest is told so and offered Sign in where an account has Account', () => {
  const navigate = mock();
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={{ usernameLabel: '@QuietOtter482', email: null, avatar: null }}
      connectivity="online"
      onNavigate={navigate}
    />
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  expect(screen.getByText('Guest on this device')).toBeTruthy();
  expect(screen.queryByRole('menuitem', { name: 'Account' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }));
  expect(navigate).toHaveBeenCalledWith('/more/account');
});

test('a signed-in account opens Account from its menu', () => {
  const navigate = mock();
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={{
        usernameLabel: '@avery',
        email: 'avery@example.test',
        avatar: null,
      }}
      connectivity="online"
      onNavigate={navigate}
    />
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  expect(screen.queryByText('Guest on this device')).toBeNull();
  expect(screen.queryByRole('menuitem', { name: 'Sign in' })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Account' }));
  expect(navigate).toHaveBeenCalledWith('/more/account');
});

test('shows a Billing menu item navigating to /more/billing when canViewBilling is true', () => {
  const navigate = mock();
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={{
        usernameLabel: '@avery',
        email: 'avery@example.test',
        avatar: null,
      }}
      connectivity="online"
      canViewBilling
      onNavigate={navigate}
    />
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Billing' }));
  expect(navigate).toHaveBeenCalledWith('/more/billing');
  expect(waitsForOpening('/more/billing')).toBe(true);
  expect(waitsForOpening('/profile/billing')).toBe(false);
});

function openBeforeAnythingIsKnown(
  onNavigate: (href: string) => void = () => undefined
): { readonly becomeGuest: () => void } {
  const [known, setKnown] = createSignal(false);
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={{
        usernameLabel: known() ? '@QuietOtter482' : null,
        email: null,
        avatar: null,
      }}
      connectivity={known() ? 'online' : 'pending'}
      canViewBilling={known()}
      onNavigate={onNavigate}
    />
  ));
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
  return {
    becomeGuest: () => {
      setKnown(true);
      flush();
    },
  };
}

// regression: account-row-rebuilt-under-the-finger
test('a press on Account is not lost when the row turns into Sign in', () => {
  const navigate = mock();
  const { becomeGuest } = openBeforeAnythingIsKnown(navigate);
  const pressed = screen.getByRole('menuitem', { name: 'Account' });

  becomeGuest();

  expect(pressed.isConnected).toBe(true);
  expect(screen.getByRole('menuitem', { name: 'Sign in' })).toBe(pressed);
  fireEvent.click(pressed);
  expect(navigate).toHaveBeenCalledWith('/more/account');
});

// regression: account-menu-rows-arrive-late
test('an account menu opened before anything is known keeps every row where it is', () => {
  const { becomeGuest } = openBeforeAnythingIsKnown();
  const rows = () => screen.getAllByRole('menuitem');
  const headerLines = () =>
    document.querySelectorAll('[data-component="FloatingMenuHeader"] p').length;
  const before = rows();
  const lines = headerLines();
  const billing = screen.getByRole('menuitem', { name: 'Billing' });
  expect(billing).toBeDisabled();

  becomeGuest();

  expect(rows()).toHaveLength(before.length);
  expect(rows().every((row, place) => row === before[place])).toBe(true);
  expect(screen.getByRole('menuitem', { name: 'Billing' })).toBe(billing);
  expect(billing).toBeEnabled();
  expect(screen.getByText('Guest on this device')).toBeTruthy();
  expect(headerLines()).toBe(lines);
  expect(lines).toBe(2);
});

// regression: long-name-pushes-the-account-menu-down
test('a name that arrives in the open account menu takes one line, and all it needs the next time', () => {
  const { becomeGuest } = openBeforeAnythingIsKnown();
  becomeGuest();
  expect(screen.getByText('@QuietOtter482')).toHaveClass('truncate');
  expect(screen.getByText('Guest on this device')).toHaveClass('truncate');

  const trigger = screen.getByRole('button', { name: 'Account menu' });
  fireEvent.keyDown(document.body, { key: 'Escape' });
  flush();
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByText('@QuietOtter482')).not.toHaveClass('truncate');
});

function mountGlobalMenu(): void {
  const history = memoryHistory();
  const Router = createRouter({
    routes: [
      {
        path: '/',
        component: () => (
          <DevicePortsProvider
            network={{
              getState: () =>
                Promise.resolve({
                  type: 'WIFI',
                  isConnected: true,
                  isInternetReachable: true,
                }),
              subscribe: () => () => undefined,
            }}
            devMenu={{ registerItems: () => Promise.resolve() }}
          >
            <OfflinePreferenceProvider
              controller={{
                isOffline: () => false,
                setOffline: () => undefined,
                subscribe: () => () => undefined,
                ready: () => Promise.resolve(),
                persisted: () => Promise.resolve(),
              }}
            >
              <SyncStatusRoot>
                <GlobalMenuIdentityRoot>
                  <AppHeaderGlobalMenu />
                </GlobalMenuIdentityRoot>
              </SyncStatusRoot>
            </OfflinePreferenceProvider>
          </DevicePortsProvider>
        ),
      },
    ],
    history: {
      get: history.get,
      set: history.set,
      init: history.listen,
      utils: { go: history.go },
    },
  });
  renderChrome(() => (
    <Router>
      {(route) => <Journey history="local">{route.children}</Journey>}
    </Router>
  ));
}

test('hover preload keeps the trigger mounted across click and subsequent mounts', async () => {
  mountGlobalMenu();
  const trigger = screen.getByTestId(Handles.statusCurrentUser);
  fireEvent.pointerEnter(trigger);
  await Promise.resolve();
  await Promise.resolve();
  expect(trigger.isConnected).toBe(true);
  fireEvent.click(trigger);
  flush();
  await waitFor(() =>
    expect(screen.getByTestId(Handles.globalMenuAccount)).toBeTruthy()
  );

  cleanup();
  mountGlobalMenu();
  const secondTrigger = screen.getByTestId(Handles.statusCurrentUser);
  fireEvent.pointerEnter(secondTrigger);
  await Promise.resolve();
  fireEvent.click(secondTrigger);
  flush();
  await waitFor(() =>
    expect(screen.getByTestId(Handles.globalMenuAccount)).toBeTruthy()
  );
});
