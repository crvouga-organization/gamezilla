import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { labelInName } from '@platform/a11y-shared/name-rules';
import { preloadFloatingMenu } from '@platform/design-system-client/testing';
import { Observation } from '@platform/ui-evidence-client/testing';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import {
  GlobalMenuIdentityRoot,
  useGlobalMenuIdentityPublisher,
} from '@product/app-env-client/global-menu-identity-context';
import { AccountMenuIdentity } from '@product/app-root-client/account-menu-identity';
import { AppHeaderGlobalMenu } from '@product/app-root-client/app-header-global-menu';
import { AppHeaderGlobalMenuView } from '@product/app-root-client/app-header-global-menu-view';
import { DevicePortsProvider } from '@product/app-root-client/device-ports-context';
import { OfflinePreferenceProvider } from '@product/app-root-client/offline-preference';
import { waitsForOpening } from '@product/app-root-client/opening-route';
import { SyncStatusRoot } from '@product/app-root-client/sync-status-context';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { Handles } from '@product/test-ids-shared/handles';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { renderChrome } from './render-chrome';

beforeAll(preloadFloatingMenu);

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

const LONG_ADDRESS =
  'a.really.long.email.address.that.keeps.going@subdomain.example.com';
const LONG_HANDLE = '@Grandmaster_of_midnight_blitz_7';

test.each([LONG_HANDLE, null])(
  'the compact menu retains the complete accessible identity for %s',
  (usernameLabel) => {
    const navigate = mock();
    renderChrome(
      () => (
        <AppHeaderGlobalMenuView
          identity={{ usernameLabel, email: LONG_ADDRESS, avatar: null }}
          connectivity="online"
          onNavigate={navigate}
        />
      ),
      { width: 320, height: 700 }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    const identity = usernameLabel
      ? [usernameLabel, LONG_ADDRESS]
      : [LONG_ADDRESS];
    expect(
      screen.getByRole('menu', { name: identity.join(' ') })
    ).toBeVisible();
    for (const text of identity) {
      expect(screen.getByTitle(text)).toBeVisible();
    }
    fireEvent.click(screen.getByRole('menuitem', { name: 'Account' }));
    expect(navigate).toHaveBeenCalledWith('/more/account');
  }
);

test('Account shows the full published identity and removes it when it changes', () => {
  let publish: ReturnType<typeof useGlobalMenuIdentityPublisher> = mock();
  function Identity() {
    publish = useGlobalMenuIdentityPublisher();
    return <AccountMenuIdentity holdsEmail={false} />;
  }
  renderChrome(
    () => (
      <GlobalMenuIdentityRoot>
        <Identity />
      </GlobalMenuIdentityRoot>
    ),
    { width: 320, height: 700 }
  );
  publish({ usernameLabel: LONG_HANDLE, email: LONG_ADDRESS, avatar: null });
  flush();
  expect(screen.getByText(LONG_HANDLE)).toBeVisible();
  expect(screen.getByText(LONG_ADDRESS)).toBeVisible();
  publish({ usernameLabel: '@QuietOtter482', email: null, avatar: null });
  flush();
  expect(screen.getByText('@QuietOtter482')).toBeVisible();
  expect(screen.queryByText(LONG_ADDRESS)).toBeNull();
  expect(screen.queryByText(LONG_HANDLE)).toBeNull();
});

// regression: account-screen-jumps-when-the-email-arrives
test('Account holds the lines its name and email arrive into', () => {
  let publish: ReturnType<typeof useGlobalMenuIdentityPublisher> = mock();
  function Identity() {
    publish = useGlobalMenuIdentityPublisher();
    return (
      <Observation testId="identity">
        <AccountMenuIdentity holdsEmail />
      </Observation>
    );
  }
  renderChrome(() => (
    <GlobalMenuIdentityRoot>
      <Identity />
    </GlobalMenuIdentityRoot>
  ));
  const shape = () =>
    [...screen.getByTestId('identity').querySelectorAll('*')].map(
      (line) => line.tagName
    );
  const arriving = shape();
  expect(arriving.length).toBeGreaterThan(1);
  publish({ usernameLabel: '@avery', email: null, avatar: null });
  flush();
  expect(shape()).toEqual(arriving);
  publish({
    usernameLabel: '@avery',
    email: 'avery@example.test',
    avatar: null,
  });
  flush();
  expect(shape()).toEqual(arriving);
  expect(screen.getByText('avery@example.test')).toBeVisible();
});

test('shows the configured offer in the menu navigating to /more/billing when canViewBilling is true', () => {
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
  fireEvent.click(screen.getByRole('menuitem', { name: OFFER_NAME }));
  expect(navigate).toHaveBeenCalledWith('/more/billing');
  expect(waitsForOpening('/more/billing')).toBe(true);
  expect(waitsForOpening('/profile/billing')).toBe(false);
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
