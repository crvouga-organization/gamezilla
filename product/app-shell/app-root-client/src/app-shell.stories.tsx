import {
  createInMemoryNetworkStatePort,
  networkStateNone,
} from '@platform/device-shared/network-state';
import { PrimaryJourney } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { defineSubClient } from '@product/app-module-client/client';
import { composeSubs } from '@product/app-module-shared/compose';
import { EXAMPLE_MEMBERSHIP_SUB } from '@product/auth-client/example-accounts.example';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AppStory, type AppStoryProps } from './app-story.example';
import { ProductApp } from './product-app';

const LOADED = { timeout: 15_000 };

function BrokenScreen(): JSX.Element {
  throw new Error('Cannot read properties of undefined (reading "rows")');
}

function ExampleSpaces(): JSX.Element {
  return <Empty scope="page" title="Spaces" body="No spaces yet." />;
}

const WITH_BROKEN_SCREEN = [
  defineSubClient({
    name: 'broken-screen',
    routes: [
      { path: '/', tab: true, component: ExampleSpaces },
      { path: '/broken', component: BrokenScreen },
    ],
  }),
];

function ExampleEditor(): JSX.Element {
  return (
    <PrimaryJourney purpose="retained-fallback" path="/profile/edit">
      <Empty
        scope="page"
        title="Edit profile"
        body="The profile feature draws its own form here."
      />
    </PrimaryJourney>
  );
}

const WITH_EDITOR = [
  defineSubClient({
    name: 'example-editor',
    routes: [{ path: '/profile/edit', component: ExampleEditor }],
  }),
];

const SHELL_APP = composeSubs([
  AUTH_SUB,
  CLIENT_CONFIG_SUB,
  PERMISSIONS_SUB,
  EXAMPLE_MEMBERSHIP_SUB,
]);

function shellAt(
  path: string,
  shell: Partial<Pick<AppStoryProps, 'env' | 'subs' | 'host'>> = {}
): () => JSX.Element {
  return () => (
    <AppStory
      path={path}
      app={SHELL_APP}
      subs={shell.subs ?? []}
      env={shell.env}
      host={shell.host}
    />
  );
}

const withShortcuts = shellAt('/more', { host: { manageShortcutScope: true } });

const meta = {
  id: 'screens-app-shell',
  title: 'Screens/App/Shell',
  component: ProductApp,
  parameters: { liveAudio: true },
  render: () => shellAt('/more')(),
} satisfies Meta<typeof ProductApp>;
export default meta;
type Story = StoryObj<typeof ProductApp>;

/** Settings, in the shell the whole product shares. */
export const Settings: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText('Billing', undefined, LOADED);
    await expect(shown).toBeVisible();
  },
};

/** A page that is not a tab, such as the privacy policy, in the same shell. */
export const PrivacyPolicy: Story = {
  render: () => shellAt('/privacy')(),
};

/** A screen crashed, and the person can try again or leave it. */
export const ScreenCrashed: Story = {
  render: () => shellAt('/broken', { subs: WITH_BROKEN_SCREEN })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByRole(
      'button',
      { name: 'Try again' },
      LOADED
    );
    await expect(shown).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Go to Spaces' })
    ).toBeEnabled();
    await expect(
      canvas.getByRole('button', { name: 'Send feedback' })
    ).toBeEnabled();
    await expect(
      canvas.getByRole('button', { name: 'More help' })
    ).toHaveAttribute('aria-expanded', 'false');
  },
};

/** Edit profile opens in the pane the shell keeps for it between visits. */
export const EditProfilePane: Story = {
  render: () => shellAt('/profile/edit', { subs: WITH_EDITOR })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText(
      'The profile feature draws its own form here.',
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};

/** The device is offline: the shell says so, and Connection explains it. */
export const DeviceOffline: Story = {
  render: () =>
    shellAt('/more/troubleshooting', {
      env: () => ({
        network: createInMemoryNetworkStatePort(networkStateNone()),
      }),
    })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText(
      'This device is offline',
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};

/** The command palette finds any screen or task by name. */
export const CommandPalette: Story = {
  render: () => withShortcuts(),
  play: async (context) => {
    await Settings.play?.(context);
    await userEvent.keyboard('{Control>}k{/Control}');
    const canvas = within(document.body);
    const shown = await canvas.findByTestId(
      Handles.commandPaletteInput,
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};

/** The performance monitor floats over any screen until it is hidden. */
export const PerformanceMonitor: Story = {
  render: () => withShortcuts(),
  play: async (context) => {
    await CommandPalette.play?.(context);
    const page = within(document.body);
    await userEvent.type(
      page.getByTestId(Handles.commandPaletteInput),
      'performance monitor'
    );
    const target = await page.findByText('Show performance monitor');
    await userEvent.click(target);
    const monitor = await page.findByRole(
      'button',
      { name: /^Performance monitor/ },
      LOADED
    );
    await userEvent.click(monitor);
    const shown = await page.findByRole(
      'button',
      { name: 'Hide performance monitor' },
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};
