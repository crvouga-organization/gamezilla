import { afterEach, expect, test } from 'bun:test';
import { AppHeaderGlobalMenuView } from '@product/app-root-client/app-header-global-menu-view';
import { OFFER_NAME } from '@product/product-identity-shared/product-identity';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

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

function mountMenu(defaultOpen: boolean) {
  const [canViewBilling, setCanViewBilling] = createSignal(false);
  const [identity, setIdentity] = createSignal<typeof GUEST | typeof MEMBER>(
    GUEST
  );
  renderChrome(() => (
    <AppHeaderGlobalMenuView
      identity={identity()}
      connectivity="online"
      canViewBilling={canViewBilling()}
      defaultOpen={defaultOpen}
      onNavigate={() => undefined}
    />
  ));
  return {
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

test('an offer known before the account menu opens is in it at once', () => {
  const menu = mountMenu(false);
  menu.allowBilling();
  pressTrigger();
  flush();
  expect(rowNames()).toContain(OFFER_NAME);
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
