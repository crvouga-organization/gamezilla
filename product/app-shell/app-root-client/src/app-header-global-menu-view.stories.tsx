import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { BOOT_GLOBAL_MENU_IDENTITY } from '@product/app-env-client/global-menu-identity-context';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { STORY_SIGNED_IN_IDENTITY } from './account-face-story.example';
import { AppHeaderGlobalMenuView } from './app-header-global-menu-view';

const withHeaderEnd = createJSXDecorator((Story) => (
  <ExampleContext subject="account">
    <Story />
  </ExampleContext>
));

const meta = {
  id: 'screens-shell-account-menu',
  title: 'Screens/Shell/Account menu',
  component: AppHeaderGlobalMenuView,
  tags: ['autodocs'],
  decorators: [withHeaderEnd],
  parameters: {
    appRouter: true,
    appFrame: false,
    controls: { exclude: ['identity'] },
  },
  args: {
    identity: STORY_SIGNED_IN_IDENTITY,
    connectivity: 'online',
    onNavigate: fn(),
  },
} satisfies Meta<typeof AppHeaderGlobalMenuView>;
export default meta;
type Story = StoryObj<typeof meta>;

async function openMenu(
  canvasElement: HTMLElement,
  issue?: 'Offline' | 'Sync issue'
) {
  const canvas = within(canvasElement.ownerDocument.body);
  const trigger = await canvas.findByRole('button', { name: 'Account menu' });
  await userEvent.click(trigger);
  const settings = await canvas.findByRole('menuitem', { name: 'Settings' });
  await expect(settings).toBeVisible();
  if (issue) {
    await expect(
      canvas.getByRole('menuitem', {
        name: `Connection status ${issue}`,
      })
    ).toBeVisible();
  } else {
    await expect(
      canvas.queryByRole('menuitem', { name: /Connection status/ })
    ).toBeNull();
  }
  return canvas;
}

/** Closed: only the person's face shows in the header. */
export const Closed: Story = {};

/** A signed-in player can visit a destination or mute without leaving play. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement);
    await expect(
      menu.getAllByRole('menuitem').map((row) => row.textContent)
    ).toEqual(['Account', 'Settings', 'Mute sound', 'Usage']);
  },
};

/** Before anyone is published (boot), the header falls back to "Account". */
export const OpenWithoutIdentity: Story = {
  args: {
    identity: BOOT_GLOBAL_MENU_IDENTITY,
    connectivity: 'warning',
  },
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement, 'Sync issue');
  },
};

export const MuteSound: Story = {
  play: async ({ args, canvasElement }) => {
    const menu = await openMenu(canvasElement);
    const mute = await menu.findByRole('menuitem', {
      name: 'Mute sound',
    });
    await userEvent.click(mute);
    await expect(args.onNavigate).not.toHaveBeenCalled();
    await openMenu(canvasElement);
    const unmute = await menu.findByRole('menuitem', {
      name: 'Unmute sound',
    });
    await expect(unmute).toBeVisible();
  },
};

/**
 * A guest on this device: the header says so under their username, and the
 * first row invites them to sign in.
 */
export const OpenGuest: Story = {
  args: {
    identity: {
      ...STORY_SIGNED_IN_IDENTITY,
      usernameLabel: '@QuietOtter482',
      email: null,
    },
  },
  play: async ({ canvasElement }) => {
    const menu = await openMenu(canvasElement);
    await expect(menu.getByText('Guest on this device')).toBeVisible();
    await expect(menu.queryByRole('menuitem', { name: 'Account' })).toBeNull();
    await expect(menu.getByRole('menuitem', { name: 'Sign in' })).toBeVisible();
  },
};

/** A guest's Sign in row opens the account screen, where signing in starts. */
export const GuestSignIn: Story = {
  args: {
    identity: {
      ...STORY_SIGNED_IN_IDENTITY,
      usernameLabel: '@QuietOtter482',
      email: null,
    },
  },
  play: async ({ args, canvasElement }) => {
    const menu = await openMenu(canvasElement);
    await userEvent.click(menu.getByRole('menuitem', { name: 'Sign in' }));
    await expect(args.onNavigate).toHaveBeenCalledWith('/more/account');
  },
};

/** The device is offline: the connection row says so before it is opened. */
export const OpenOffline: Story = {
  args: { connectivity: 'offline' },
  play: async ({ canvasElement }) => {
    await openMenu(canvasElement, 'Offline');
  },
};

/** A single-line handle and a bounded address still name the menu in full. */
export const OpenLongIdentity: Story = {
  args: {
    canViewBilling: true,
    identity: {
      ...STORY_SIGNED_IN_IDENTITY,
      usernameLabel: '@Grandmaster_of_midnight_blitz_7',
      email:
        'a.really.long.email.address.that.keeps.going@subdomain.example.com',
    },
  },
  play: async ({ args, canvasElement }) => {
    const menu = await openMenu(canvasElement);
    const { usernameLabel, email } = args.identity;
    await expect(
      menu.getByRole('menu', { name: `${usernameLabel} ${email}` })
    ).toBeVisible();
    for (const text of [usernameLabel, email]) {
      if (!text) continue;
      const line = menu.getByTitle(text);
      const height = Number.parseFloat(getComputedStyle(line).lineHeight);
      const rows = text === usernameLabel ? 1 : 2;
      await expect(line.getBoundingClientRect().height).toBeLessThanOrEqual(
        rows * height + 1
      );
    }
  },
};
