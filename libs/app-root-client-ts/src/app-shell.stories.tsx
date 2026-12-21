import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import { defineSubClient } from '@libs/sub-client-ts/client';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  createInMemoryNetworkStatePort,
  networkStateNone,
} from '@pkgs/device-shared-ts/network-state';
import type { JSX } from '@solidjs/web';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { seedPeople } from './app-people.example';
import { AppStory, type AppStoryProps } from './app-story.example';
import { ProductApp } from './product-app';

const LOADED = { timeout: 15_000 };

function BrokenScreen(): JSX.Element {
  throw new Error('Cannot read properties of undefined (reading "rows")');
}

const WITH_BROKEN_SCREEN = [
  defineSubClient({
    name: 'broken-screen',
    routes: [{ path: '/broken', component: BrokenScreen }],
  }),
  PROFILE_CLIENT,
];

function signedInAt(app: Partial<AppStoryProps>): () => JSX.Element {
  return () => (
    <AppStory
      path="/more"
      signedIn
      data={[seedPeople]}
      subs={[PROFILE_CLIENT]}
      {...app}
    />
  );
}

const meta = {
  id: 'screens-app-shell',
  title: 'Screens/App/Shell',
  component: ProductApp,
  parameters: { liveAudio: true },
  render: signedInAt({}),
} satisfies Meta<typeof ProductApp>;
export default meta;
type Story = StoryObj<typeof ProductApp>;

/** Settings, in the shell the whole product shares. */
export const Settings: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Billing', undefined, LOADED)
    ).toBeVisible();
  },
};

/** Edit profile opens over the profile tab, with every part to change. */
export const EditProfile: Story = {
  render: signedInAt({ path: '/profile/edit' }),
};

/** A page that is not a tab, such as the privacy policy, in the same shell. */
export const PrivacyPolicy: Story = {
  render: signedInAt({ path: '/privacy' }),
};

/** The data saved on this device could not be opened. */
export const SavedDataFailed: Story = {
  render: signedInAt({
    path: '/',
    env: () => ({
      openSqlClient: () =>
        Promise.reject(new Error('SQLITE_CORRUPT: disk image is malformed')),
    }),
  }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        'Couldn’t open your saved data',
        undefined,
        LOADED
      )
    ).toBeVisible();
  },
};

/** A screen crashed, and the person can try again or leave it. */
export const ScreenCrashed: Story = {
  render: signedInAt({ path: '/broken', subs: WITH_BROKEN_SCREEN }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole(
        'button',
        { name: 'Try again' },
        LOADED
      )
    ).toBeVisible();
  },
};

/** The device is offline: the shell says so, and Connection explains it. */
export const DeviceOffline: Story = {
  render: signedInAt({
    path: '/more/troubleshooting',
    env: () => ({ network: createInMemoryNetworkStatePort(networkStateNone()) }),
  }),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        'This device is offline',
        undefined,
        LOADED
      )
    ).toBeVisible();
  },
};

/** The command palette finds any screen or task by name. */
export const CommandPalette: Story = {
  render: signedInAt({ host: { manageShortcutScope: true } }),
  play: async (context) => {
    await Settings.play?.(context);
    await userEvent.keyboard('{Control>}k{/Control}');
    await expect(
      await within(document.body).findByTestId(
        Handles.commandPaletteInput,
        undefined,
        LOADED
      )
    ).toBeVisible();
  },
};

/** The performance monitor floats over any screen until it is hidden. */
export const PerformanceMonitor: Story = {
  render: CommandPalette.render,
  play: async (context) => {
    await CommandPalette.play?.(context);
    const page = within(document.body);
    await userEvent.type(
      page.getByTestId(Handles.commandPaletteInput),
      'performance monitor'
    );
    await userEvent.click(await page.findByText('Show performance monitor'));
    await expect(
      await page.findByRole(
        'button',
        { name: 'Hide performance monitor' },
        LOADED
      )
    ).toBeVisible();
  },
};
