import { Resume } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Application } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { STORY_SIGNED_IN_IDENTITY } from './account-face-story.example';
import { AppBarView } from './app-bar-view';
import { AppHeaderGlobalMenuView } from './app-header-global-menu-view';
import { ConnectionStatusIndicator } from './app-status-story.example';
import {
  STORY_APP_TABS,
  STORY_LONG_APP_TABS,
  storyAppTabsWithUnread,
} from './app-tabs-story.example';
import type { ConnectionCause } from './connection-cause';
import type { OfflineNetworkController } from './offline-network-controller';
import { OfflinePreferenceProvider } from './offline-preference';
import { WorkOfflineStatus } from './work-offline-status';

function accountMenu() {
  return (
    <AppHeaderGlobalMenuView
      identity={STORY_SIGNED_IN_IDENTITY}
      connectivity="online"
      onNavigate={fn()}
    />
  );
}

function offlineController(offline: boolean): OfflineNetworkController {
  return {
    isOffline: () => offline,
    setOffline: fn(),
    subscribe: () => () => undefined,
    ready: () => Promise.resolve(),
    persisted: () => Promise.resolve(),
  };
}

function statusAndAccount(cause: ConnectionCause, workingOffline: boolean) {
  return (
    <OfflinePreferenceProvider controller={offlineController(workingOffline)}>
      <Section purpose="heading">
        <WorkOfflineStatus />
        <ConnectionStatusIndicator cause={cause} />
        {accountMenu()}
      </Section>
    </OfflinePreferenceProvider>
  );
}

const meta = {
  id: 'screens-shell-app-bar',
  title: 'Screens/Shell/App bar',
  component: AppBarView,
  tags: ['autodocs', 'viewport-desktop'],
  globals: { viewport: { value: 'desktop', isRotated: false } },
  parameters: {
    appRouter: true,
    appFrame: false,
    controls: { exclude: ['tabs'] },
  },
  args: { tabs: STORY_APP_TABS, pathname: '/', onSelect: fn() },
  render: (args) => (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      status={null}
      notifications={null}
      account={accountMenu()}
    >
      {null}
    </Application>
  ),
} satisfies Meta<typeof AppBarView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * State A, no space open: the floating bar with the product's mark, Spaces
 * current on a raised violet tile, and the account in its well.
 */
export const SpacesCurrent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('banner')).toBeVisible();
    const nav = canvas.getByRole('navigation', { name: 'Navigation' });
    const current = within(nav).getByRole('button', { name: 'Spaces' });
    await expect(current).toHaveAttribute('aria-current', 'page');
  },
};

/** On Search: its tile is the current page. */
export const SearchCurrent: Story = { args: { pathname: '/search' } };

/** On the inbox: the Notifications tile is the current page. */
export const NotificationsCurrent: Story = {
  args: { pathname: '/notifications' },
};

/**
 * Unread notifications: the count sits on the bell, and the destination's
 * name says it too, so it is never carried by sight alone.
 */
export const UnreadNotifications: Story = {
  args: { tabs: storyAppTabsWithUnread(3) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Notifications, 3 unread' })
    ).toBeVisible();
  },
};

/** More unread than fits: the count stops at 99+. */
export const ManyUnreadNotifications: Story = {
  args: { tabs: storyAppTabsWithUnread(128), pathname: '/notifications' },
};

/** A nested route keeps its tab's tile current. */
export const ProfileCurrent: Story = { args: { pathname: '/profile/friends' } };

/** A page outside every tab (a missing page): none is current. */
export const NoneCurrent: Story = { args: { pathname: '/no-such-page' } };

/** Long labels: in a narrow window labels give way and the art stays. */
export const LongLabels: Story = { args: { tabs: STORY_LONG_APP_TABS } };

/** Pressing a destination hands its tab to the shell to navigate. */
export const SelectProfile: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const profile = await canvas.findByRole('button', { name: 'Profile' });
    await userEvent.click(profile);
    await expect(args.onSelect).toHaveBeenCalledWith(STORY_APP_TABS[3]);
  },
};

/** Tab walks the bar in reading order: destinations, then the account. */
export const KeyboardNavigation: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Spaces' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Search' })).toHaveFocus();
  },
};

/**
 * State C, a space minimized: the app bar returns with the space's live
 * return control inside it, before the account, so the bar keeps its height
 * and nothing below it moves.
 */
export const LiveSpace: Story = {
  render: (args) => (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      status={null}
      notifications={null}
      account={accountMenu()}
    >
      <Resume
        title="Chess"
        detail="your turn"
        label="Return to Chess, your turn"
        open={fn()}
      />
    </Application>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      within(canvas.getByRole('banner')).getByRole('button', {
        name: 'Return to Chess, your turn',
      })
    ).toBeVisible();
  },
};

/** A space that lost touch: the light turns amber and the words say so. */
export const LiveSpaceReconnecting: Story = {
  render: (args) => (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      status={null}
      notifications={null}
      account={accountMenu()}
    >
      <Resume
        title="Battleship"
        detail="reconnecting"
        status="reconnecting"
        label="Return to Battleship, reconnecting"
        open={fn()}
      />
    </Application>
  ),
};

/** Work offline is on: a badge says so beside the device mark. */
export const WorkingOffline: Story = {
  render: (args) => (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      account={statusAndAccount('workingOffline', true)}
      status={null}
      notifications={null}
    >
      {null}
    </Application>
  ),
};

/**
 * The device has no internet: the device mark appears beside the account,
 * named "On this device. Changes sync when connected."
 */
export const DeviceOffline: Story = {
  render: (args) => (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      account={statusAndAccount('deviceOffline', false)}
      status={null}
      notifications={null}
    >
      {null}
    </Application>
  ),
};

/** Online, but the server can't be reached: the same quiet device mark. */
export const ServerUnreachable: Story = {
  render: (args) => (
    <Application
      navigation={
        <AppBarView
          tabs={args.tabs}
          pathname={args.pathname}
          onSelect={args.onSelect}
        />
      }
      account={statusAndAccount('unreachable', false)}
      status={null}
      notifications={null}
    >
      {null}
    </Application>
  ),
};
