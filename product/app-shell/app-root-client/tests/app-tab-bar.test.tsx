import { describe, expect, test } from 'bun:test';
import {
  requiredContext,
  requiredOwned,
} from '@platform/a11y-shared/aria-rules';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import type { ComposedSubClients } from '@product/app-module-client/compose-client';
import { AppCompositionProvider } from '@product/app-root-client/app-subs-context';
import { AppTabBar } from '@product/app-root-client/app-tab-bar';
import { screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { renderChrome } from './render-chrome';

const TABS = [
  {
    name: 'spaces',
    href: '/',
    order: 0,
    label: () => 'Spaces',
    destination: 'spaces' as const,
    testID: 'tab-spaces',
  },
  {
    name: 'profile',
    href: '/profile',
    order: 1,
    label: () => 'Profile',
    destination: 'profile' as const,
    testID: 'tab-profile',
  },
];

function Passthrough(props: { readonly children: JSX.Element }): JSX.Element {
  return <>{props.children}</>;
}

function inboxTab(unread: number) {
  return {
    name: 'notifications',
    href: '/notifications',
    order: 2,
    label: () => 'Notifications',
    destination: { inbox: () => () => unread },
    testID: 'tab-notifications',
  };
}

function clientsWith(tabs: ComposedSubClients['tabs']): ComposedSubClients {
  return {
    subNames: [],
    routes: [],
    tabs,
    Chrome: Passthrough,
    Session: Passthrough,
    tabsDocks: [],
    tabsDockPlaces: [],
    useOwnName: () => () => '',
    prefetch: () => Promise.resolve(),
  };
}

function renderTabBar(tabs: ComposedSubClients['tabs'] = TABS): void {
  renderChrome(() => (
    <AppCompositionProvider
      value={{
        clients: clientsWith(tabs),
        loadApp: () => Promise.reject(new Error('not loaded')),
      }}
    >
      <AppTabBar pathname="/" onSelect={() => undefined} />
    </AppCompositionProvider>
  ));
}

describe('app tab bar', () => {
  // regression: a11y-tab-bar-empty-tablist
  test('is a navigation of buttons, never a tab list without tabs (ACT bc4a75)', () => {
    renderTabBar();
    const failures = auditTree(document.body, [requiredOwned, requiredContext]);
    expect(failures.map(formatFailure)).toEqual([]);
    expect(screen.getByRole('navigation')).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: 'Spaces' })
        .getAttribute('aria-current')
    ).toBe('page');
    const order = Array.from(
      screen.getByRole('navigation').querySelectorAll('[data-testid]')
    ).map((tab) => tab.getAttribute('data-testid'));
    expect(order).toEqual(['tab-spaces', 'tab-profile']);
    expect(screen.getByTestId('tab-profile').hasAttribute('aria-current')).toBe(
      false
    );
  });

  test('the notifications tab says how many are unread, which its badge only shows', () => {
    renderTabBar([...TABS, inboxTab(3)]);
    expect(
      screen.getByRole('button', { name: '3 Notifications, unread' })
    ).toBeTruthy();
    expect(screen.getByTestId('tab-notifications').textContent).toContain('3');
  });

  test('past ninety-nine the count is capped in both the badge and the name', () => {
    renderTabBar([...TABS, inboxTab(128)]);
    expect(
      screen.getByRole('button', { name: '99+ Notifications, unread' })
    ).toBeTruthy();
  });

  test('with nothing unread the tab is named by its label alone', () => {
    renderTabBar([...TABS, inboxTab(0)]);
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
  });
});
