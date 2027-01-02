import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { preloadFloatingMenu } from '@platform/design-system-client/testing';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import { AppHeaderGlobalMenuView } from '@product/app-root-client/app-header-global-menu-view';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

// Menus open in the same turn as the press; load their panel first.
beforeAll(preloadFloatingMenu);

afterEach(cleanup);

const GUEST = { usernameLabel: '@QuietOtter482', email: null, avatar: null };
const MEMBER = {
  usernameLabel: '@avery',
  email: 'avery@example.test',
  avatar: null,
};

function rowNames(): readonly string[] {
  return screen
    .getAllByRole('menuitem')
    .map((row) => row.textContent?.trim() ?? '');
}

function pressTrigger(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
}

function mountMenu(defaultOpen: boolean, status: Availability = 'online') {
  const navigate = mock();
  const [connectivity, setConnectivity] = createSignal(status);
  const [canViewBilling, setCanViewBilling] = createSignal(false);
  const [identity, setIdentity] = createSignal<typeof GUEST | typeof MEMBER>(
    GUEST
  );
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={identity()}
      connectivity={connectivity()}
      canViewBilling={canViewBilling()}
      defaultOpen={defaultOpen}
      onNavigate={navigate}
    />
  ));
  return {
    navigate,
    setConnectivity,
    allowBilling: () => {
      setCanViewBilling(true);
      flush();
    },
    signIn: () => {
      setIdentity(MEMBER);
      flush();
    },
  };
}

test.each(['online', 'pending'] as const)(
  'during %s the account menu offers destinations and just one device shortcut',
  (status) => {
    const menu = mountMenu(false, status);
    pressTrigger();
    flush();
    expect(rowNames()).toEqual(['Sign in', 'Settings', 'Mute sound', 'Usage']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    expect(menu.navigate).toHaveBeenCalledWith('/more');
  }
);

test.each([
  ['offline', 'Offline'],
  ['warning', 'Sync issue'],
] as const)('%s offers direct help until the menu closes', (status, label) => {
  const menu = mountMenu(true, status);
  flush();
  const help = screen.getByRole('menuitem', {
    name: `Connection status ${label}`,
  });
  help.focus();
  menu.setConnectivity('online');
  flush();
  expect(
    screen.getByRole('menuitem', { name: 'Connection status Online' })
  ).toBe(help);
  expect(document.activeElement).toBe(help);
  fireEvent.click(help);
  expect(menu.navigate).toHaveBeenCalledWith('/more/troubleshooting');
  pressTrigger();
  flush();
  expect(
    screen.queryByRole('menuitem', { name: /Connection status/ })
  ).toBeNull();
});

test.each([false, true])(
  'an open account menu keeps its rows in place when the offer turns up (already opening: %p)',
  (opening) => {
    // regression: account-menu-rows-jump-when-the-offer-arrives
    const menu = mountMenu(opening);
    if (!opening) pressTrigger();
    flush();
    const before = rowNames();
    expect(before).toContain('Usage');
    menu.allowBilling();
    expect(rowNames()).toEqual(before);
    fireEvent.keyDown(document, { key: 'Escape' });
    flush();
    pressTrigger();
    flush();
    expect(rowNames()).toContain(OFFER_NAME);
  }
);

test('an offer known on open follows the immediate mute shortcut', () => {
  const menu = mountMenu(false);
  menu.allowBilling();
  pressTrigger();
  flush();
  expect(rowNames()).toEqual([
    'Sign in',
    'Settings',
    'Mute sound',
    OFFER_NAME,
    'Usage',
  ]);
});

test('an open account menu still turns Sign in into Account', () => {
  const menu = mountMenu(false);
  pressTrigger();
  flush();
  expect(rowNames()).toContain('Sign in');
  menu.signIn();
  expect(rowNames()).toContain('Account');
  expect(rowNames()).not.toContain('Sign in');
});
