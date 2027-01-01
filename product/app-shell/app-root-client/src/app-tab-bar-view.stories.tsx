import { Resume } from '@platform/ui-semantic-client/semantic-collection';
import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AppTabBarView } from './app-tab-bar-view';
import {
  STORY_APP_TABS,
  STORY_LONG_APP_TABS,
  storyAppTabsWithUnread,
} from './app-tabs-story.example';

const meta = {
  id: 'screens-shell-tab-bar',
  title: 'Screens/Shell/Tab bar',
  component: AppTabBarView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    appFrame: false,
    controls: { exclude: ['tabs'] },
  },
  args: { tabs: STORY_APP_TABS, pathname: '/', onSelect: fn() },
  decorators: [
    (Story) => (
      <ExampleContext subject="workspace">
        <Story />
      </ExampleContext>
    ),
  ],
} satisfies Meta<typeof AppTabBarView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** At home: Spaces is the current page. */
export const SpacesCurrent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const navigation = canvas.getByRole('navigation', { name: 'Navigation' });
    const illustrations = {
      Spaces: 'dinosaur',
      Search: 'magnifier',
      Notifications: 'bell',
      Profile: 'profile-card',
    };
    for (const [name, drawing] of Object.entries(illustrations)) {
      const tab = canvas.getByRole('button', { name });
      const art = tab.querySelector<SVGSVGElement>(
        'svg[data-icon-family="artwork"]'
      );
      if (!art) throw new Error(`Missing illustration for ${name}`);
      await expect(art).toHaveAttribute('data-art', drawing);
      await expect(art).toHaveAttribute('aria-hidden', 'true');
      const ink = art.getBBox();
      await expect(ink.width).toBeGreaterThan(0);
      await expect(ink.height).toBeGreaterThan(0);
      const picture = art.getBoundingClientRect();
      const target = tab.getBoundingClientRect();
      await expect(picture.width).toBe(28);
      await expect(picture.height).toBe(28);
      await expect(target.width).toBeGreaterThanOrEqual(44);
      await expect(target.height).toBeGreaterThanOrEqual(44);
      await expect(tab).toHaveTextContent(name);
    }
    await expect(navigation.scrollWidth).toBeLessThanOrEqual(
      navigation.clientWidth
    );
  },
};

/** On Search: its tab is the current page. */
export const SearchCurrent: Story = { args: { pathname: '/search' } };

/** On the inbox: Notifications is the current page. */
export const NotificationsCurrent: Story = {
  args: { pathname: '/notifications' },
};

/** A nested route keeps its tab current (a profile sub-screen → Profile). */
export const ProfileCurrent: Story = { args: { pathname: '/profile/friends' } };

/** A route outside every tab (a missing page) marks no tab current. */
export const NoTabCurrent: Story = {
  args: { pathname: '/no-such-page' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const illustrations = {
      Spaces: 'dinosaur',
      Search: 'magnifier',
      Notifications: 'bell',
      Profile: 'profile-card',
    };
    for (const [name, drawing] of Object.entries(illustrations)) {
      await expect(canvas.getByRole('button', { name })).not.toHaveAttribute(
        'aria-current'
      );
    }
  },
};

/** An open space belongs to Spaces, so Spaces stays current inside it. */
export const SpaceKeepsSpacesCurrent: Story = {
  args: { pathname: '/space/abc' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Spaces' })
    ).toHaveAttribute('aria-current', 'page');
  },
};

/**
 * Unread notifications: the count sits on the bell, and the tab's name says
 * it too, so it is never carried by sight alone.
 */
export const UnreadNotifications: Story = {
  args: { tabs: storyAppTabsWithUnread(3) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tab = canvas.getByRole('button', {
      name: '3 Notifications, unread',
    });
    await expect(tab).toHaveTextContent('3');
  },
};

/** More unread than fits: the count stops at 99+ and stays inside its tab. */
export const ManyUnreadNotifications: Story = {
  args: { tabs: storyAppTabsWithUnread(128), pathname: '/notifications' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tab = canvas.getByRole('button', {
      name: '99+ Notifications, unread',
    });
    await expect(tab).toHaveAttribute('aria-current', 'page');
  },
};

/** Long localized labels truncate within their tab. */
export const LongLabels: Story = { args: { tabs: STORY_LONG_APP_TABS } };

/** A single composed sub contributes a single tab. */
export const SingleTab: Story = { args: { tabs: STORY_APP_TABS.slice(0, 1) } };

/** Pressing a tab hands its spec to the shell to navigate. */
export const SelectSearch: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const search = await canvas.findByRole('button', { name: 'Search' });
    await userEvent.click(search);
    await expect(args.onSelect).toHaveBeenCalledWith(STORY_APP_TABS[1]);
  },
};

/**
 * The running space takes its own row above the phone navigation, so it
 * covers neither the tabs nor the page's last controls.
 */
export const LiveSpace: Story = {
  render: (args) => (
    <AppTabBarView
      tabs={args.tabs}
      pathname={args.pathname}
      onSelect={args.onSelect}
      ongoing={
        <Resume
          title="Chess"
          detail="your turn"
          label="Return to Chess, your turn"
          open={fn()}
        />
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pill = await canvas.findByRole('button', {
      name: 'Return to Chess, your turn',
    });
    const tab = canvas.getByRole('button', { name: 'Spaces' });
    await expect(pill.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      tab.getBoundingClientRect().top
    );
  },
};

/** A minimized space whose connection is recovering shows its amber indicator. */
export const LiveSpaceReconnecting: Story = {
  render: (args) => (
    <AppTabBarView
      tabs={args.tabs}
      pathname={args.pathname}
      onSelect={args.onSelect}
      ongoing={
        <Resume
          status="reconnecting"
          title="Chess"
          detail="reconnecting"
          label="Return to Chess, reconnecting"
          open={fn()}
        />
      }
    />
  ),
};

/** Several minimized spaces collapse into one docked pill above the tab bar. */
export const MultipleLiveSpaces: Story = {
  render: (args) => (
    <AppTabBarView
      tabs={args.tabs}
      pathname={args.pathname}
      onSelect={args.onSelect}
      ongoing={
        <Resume
          title="4 live spaces"
          detail="Chess and 3 others"
          label="Show your 4 live spaces Chess and 3 others"
          open={fn()}
        />
      }
    />
  ),
};

/** Tab and Enter activate a long destination without requiring a pointer. */
export const KeyboardNavigation: Story = {
  args: { tabs: STORY_LONG_APP_TABS },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const home = canvas.getByRole('button', {
      name: 'Spaces and everything else',
    });
    const search = canvas.getByRole('button', {
      name: 'Search and everything else',
    });
    home.focus();
    await userEvent.tab();
    await expect(search).toHaveFocus();
    await expect(search).toHaveAttribute('title', 'Search and everything else');
    await userEvent.keyboard('{Enter}');
    await expect(args.onSelect).toHaveBeenCalledWith(STORY_LONG_APP_TABS[1]);
  },
};
