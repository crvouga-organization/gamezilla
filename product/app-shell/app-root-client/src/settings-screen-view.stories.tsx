import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import { LanguagePreferenceSlot } from '@product/app-module-client/client';
import type { LanguageChoice } from '@product/app-module-shared/language';
import { createSignal } from 'solid-js';
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { LanguageHost } from './app-shell-provider';
import { LanguageScope } from './language';
import {
  SettingsScreenView,
  type SettingsScreenViewProps,
} from './settings-screen-view';

const meta = {
  id: 'screens-settings-index',
  title: 'Screens/Settings/Settings',
  component: SettingsScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    connectivity: 'online',
    offline: false,
    canViewBilling: false,
    version: '1.0.0',
    bugReportsWaiting: 0,
    onReportBug: fn(),
    onOfflineChange: fn(),
    onNavigate: fn(),
  },
} satisfies Meta<typeof SettingsScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ConnectionHelp: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const help = await canvas.findByTestId('settings-connection-help');
    await userEvent.click(help);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole('dialog', {
      name: 'Without a connection',
    });
    await expect(dialog).toHaveTextContent('Changes sync when you reconnect.');
  },
};

/** Billing is offered when the person may view it. */
export const WithBilling: Story = { args: { canViewBilling: true } };

/** Device preferences change and change back immediately, even while offline. */
export const PreferencesChanged: Story = {
  args: { offline: true, connectivity: 'offline' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvasElement.ownerDocument.documentElement;
    const themes =
      root.dataset['theme'] === 'light' ? ['Dark', 'Light'] : ['Light', 'Dark'];
    for (const name of themes) {
      const theme = await canvas.findByRole('radio', { name });
      await userEvent.click(theme);
      await expect(theme).toHaveAttribute('aria-checked', 'true');
      await waitFor(() =>
        expect(root.dataset['theme']).toBe(name.toLowerCase())
      );
    }
    const haptics = canvas.getByRole('switch', { name: 'Haptic feedback' });
    await userEvent.click(haptics);
    await expect(haptics).toHaveAttribute('aria-checked', 'false');
    const target = await canvas.findByRole('switch', { name: 'Sound' });
    await userEvent.click(target);
    await expect(target).toHaveAttribute('aria-checked', 'false');
  },
};

export const Syncing: Story = {
  args: { connectivity: 'pending' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Syncing')).toBeVisible();
  },
};

export const PreparingOfflineGames: Story = {
  args: { offlinePlay: 'preparing' },
};

export const OfflineGamesReady: Story = {
  args: { offlinePlay: 'ready', offline: true, connectivity: 'offline' },
};

export const InstallApp: Story = {
  args: { offlinePlay: 'ready', install: fn() },
  play: async ({ canvasElement, args }) => {
    const invite = await within(canvasElement).findByText('Install app');
    await userEvent.click(invite);
    await expect(args.install).toHaveBeenCalledOnce();
  },
};

export const AddToHomeScreen: Story = {
  args: { offlinePlay: 'ready', install: 'share' },
};

export const OfflineStorageUnavailable: Story = {
  args: { offlinePlay: 'unavailable' },
};

export const CheckingAudio: Story = {
  args: {
    companion: { saved: 27, total: 80, busy: true },
    repairCompanion: fn(),
  },
};

export const AudioReady: Story = {
  args: {
    companion: { saved: 80, total: 80, busy: false },
    repairCompanion: fn(),
  },
};

export const RetryAudio: Story = {
  args: {
    companion: { saved: 27, total: 80, busy: false },
    repairCompanion: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const audio = await within(canvasElement).findByText(
      'Offline companion audio'
    );
    await userEvent.click(audio);
    await expect(args.repairCompanion).toHaveBeenCalledOnce();
  },
};

/** Sync hit a problem: the connection row reads "Sync issue". */
export const SyncIssue: Story = { args: { connectivity: 'warning' } };

/** Bug reports that could not be sent yet are counted on the row. */
export const BugReportsWaiting: Story = { args: { bugReportsWaiting: 2 } };

/** Send feedback opens the feedback form. */
export const ReportBug: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByText('Send feedback');
    await userEvent.click(target);
    await expect(args.onReportBug).toHaveBeenCalled();
  },
};

function interactiveSettings(
  args: SettingsScreenViewProps,
  withAlerts = false
) {
  const [offline, setOffline] = createSignal(args.offline);
  const [enabled, setEnabled] = createSignal(false);
  return (
    <SettingsScreenView
      canViewBilling={args.canViewBilling}
      version={args.version}
      bugReportsWaiting={args.bugReportsWaiting}
      onReportBug={args.onReportBug}
      onNavigate={args.onNavigate}
      offlinePlay={args.offlinePlay}
      install={args.install}
      companion={args.companion}
      repairCompanion={args.repairCompanion}
      offline={offline()}
      connectivity={offline() ? 'offline' : args.connectivity}
      onOfflineChange={(next) => {
        setOffline(next);
        args.onOfflineChange(next);
      }}
      notices={
        withAlerts && (
          <Collection
            scope="topic"
            title="Notifications"
            summary="While the app is closed"
          >
            <PreferenceToggle
              topic="notifications"
              title="Notify me on this device"
              description="Your turn, invites and friend requests"
              value={enabled()}
              change={setEnabled}
            />
          </Collection>
        )
      }
    />
  );
}

/** The Work offline switch asks to stop every connection. */
export const WorkOffline: Story = {
  render: (args) => interactiveSettings(args),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('switch', { name: 'Work offline' });
    await userEvent.click(target);
    await expect(args.onOfflineChange).toHaveBeenCalledWith(true);
    await expect(target).toHaveAttribute('aria-checked', 'true');
    await expect(
      canvas.getByText('Sync and multiplayer are paused')
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: /Connection status Offline/ })
    ).toBeVisible();
  },
};

/** Sound changes on the settings page. */
export const MuteSound: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('switch', { name: 'Sound' });
    await userEvent.click(target);
    await expect(target).toHaveAttribute('aria-checked', 'false');
    await expect(canvas.queryByRole('slider', { name: 'Volume' })).toBeNull();
  },
};

/** The volume is offered while sounds are on and moves in steps of five percent. */
export const SetVolume: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const slider = await canvas.findByRole('slider', { name: 'Volume' });
    await expect(slider).toHaveAttribute('step', '5');
    await fireEvent.input(slider, { target: { value: '50' } });
    await expect(slider).toHaveAttribute('aria-valuetext', '50%');
    const label = await canvas.findByText('50%');
    await expect(label).toBeVisible();
    await fireEvent.input(slider, { target: { value: '55' } });
    const adjusted = await canvas.findByText('55%');
    await expect(adjusted).toBeVisible();
    await expect(slider).toHaveAttribute('aria-valuetext', '55%');
  },
};

/** The four kinds of sound wait behind one row that says how many are on. */
export const SoundKinds: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('switch', { name: 'Game music' })
    ).toBeNull();
    const kinds = await canvas.findByRole('button', { name: /Kinds of sound/ });
    await expect(kinds).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(kinds);
    await expect(kinds).toHaveAttribute('aria-expanded', 'true');
    const music = await canvas.findByRole('switch', { name: 'Game music' });
    await userEvent.click(music);
    await expect(music).toHaveAttribute('aria-checked', 'false');
    const summary = await canvas.findByText('3 of 4 on');
    await expect(summary).toBeVisible();
  },
};

/** With sounds off there is no volume to set. */
export const NoVolumeWhileMuted: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('switch', { name: 'Sound' });
    await userEvent.click(target);
    await expect(canvas.queryByRole('slider', { name: 'Volume' })).toBeNull();
  },
};

/** Connection status opens the connection and diagnostics page. */
export const OpenConnectionStatus: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const troubleshooting = await canvas.findByText('Connection status');
    await userEvent.click(troubleshooting);
    await expect(args.onNavigate).toHaveBeenCalledWith('/more/troubleshooting');
  },
};

function withLanguage(initial: LanguageChoice, canSave = true) {
  return createJSXDecorator((Story) => {
    const [choice, setChoice] = createSignal(initial);
    return (
      <LanguagePreferenceSlot
        value={({ children }) =>
          children({
            choice,
            async save(next) {
              if (canSave) setChoice(next);
              return canSave;
            },
          })
        }
      >
        <LanguageHost>
          <LanguageScope>
            <Story />
          </LanguageScope>
        </LanguageHost>
      </LanguagePreferenceSlot>
    );
  });
}

/** The optional device notices slot, language and downloads are all present. */
export const AllSections: Story = {
  decorators: [withLanguage('en')],
  args: {
    canViewBilling: true,
    offlinePlay: 'ready',
    install: 'share',
    companion: { saved: 27, total: 80, busy: false },
    repairCompanion: fn(),
  },
  render: (args) => interactiveSettings(args, true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alerts = await canvas.findByRole('switch', {
      name: 'Notify me on this device',
    });
    await userEvent.click(alerts);
    await expect(alerts).toHaveAttribute('aria-checked', 'true');
    await expect(
      canvas.getByRole('button', { name: /Send feedback/ })
    ).toBeVisible();
    await expect(canvas.getByText('Add to Home Screen')).toBeVisible();
    await expect(canvas.getByText('Offline companion audio')).toBeVisible();
  },
};

export const Polish: Story = {
  args: { bugReportsWaiting: 22 },
  decorators: [withLanguage('pl')],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pending = await canvas.findByText('22 opinie czekają na wysłanie');
    await expect(pending).toBeVisible();
  },
};

export const Arabic: Story = {
  decorators: [withLanguage('ar')],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const arabic = await canvas.findByText('حالة الاتصال');
    await expect(arabic).toBeVisible();
    await userEvent.click(canvas.getByTestId('language-en'));
    const english = await canvas.findByText('Connection status');
    await expect(english).toBeVisible();
  },
};

export const SaveLanguageFailed: Story = {
  decorators: [withLanguage('en', false)],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const option = await canvas.findByTestId('language-pl');
    await userEvent.click(option);
    const error = await canvas.findByText(
      'Couldn’t save your language. Try again.'
    );
    await expect(error).toBeVisible();
    await expect(canvas.getByTestId('language-en')).toHaveAttribute(
      'aria-checked',
      'true'
    );
  },
};
