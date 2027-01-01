import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SyncScreenView } from './sync-screen-view';

const CONNECTED = {
  ...INITIAL_SYNC_STATUS,
  connection: 'connected',
  hasSynced: true,
  hasEverSynced: true,
  lastSyncedAtMs: 1_700_000_000_000,
} as const;

const meta = {
  id: 'screens-settings-sync',
  title: 'Screens/Settings/Sync',
  component: SyncScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['status', 'refusedCount', 'refusedChanges'] },
  },
  args: {
    cause: 'connected',
    status: CONNECTED,
    onRetry: fn(async () => CONNECTED),
  },
} satisfies Meta<typeof SyncScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Connection status makes no claim about individual edits. */
export const Connected: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const summary = await canvas.findByTestId('sync-summary');
    await expect(summary).toHaveTextContent('Connected');
    await expect(
      canvas.getByText('This device syncs automatically.')
    ).toBeVisible();
    await expect(canvas.getByTestId('sync-last-error')).toHaveTextContent(
      'Last sync error'
    );
  },
};

/** Opening the connection: the dot is pending. */
export const Connecting: Story = {
  args: { status: { ...CONNECTED, connection: 'connecting' } },
};

/** Exchanging queries with the server: the dot is pending. */
export const Syncing: Story = {
  args: { status: { ...CONNECTED, connection: 'syncing' } },
};

/** A fresh device that has never synced and is not connected: "Not synced yet". */
export const NeverSynced: Story = { args: { status: INITIAL_SYNC_STATUS } };

/** The device is offline after syncing before: changes wait on this device. */
export const Disconnected: Story = {
  args: {
    cause: 'deviceOffline',
    status: {
      ...CONNECTED,
      connection: 'disconnected',
      online: false,
      hasSynced: false,
    },
  },
};

/** A prior successful session does not override a failed service check. */
export const ServiceUnavailable: Story = {
  args: { cause: 'unreachable', status: { ...CONNECTED, online: false } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByTestId('sync-server')).toHaveTextContent(
      'Unavailable'
    );
    await expect(page.getByTestId('sync-online')).toHaveTextContent('Yes');
    await expect(page.getByTestId('sync-has-synced')).toHaveTextContent('Yes');
    await userEvent.click(page.getByRole('button', { name: 'Sync now' }));
    const answer = await screen.findByTestId('toast');
    await expect(answer).toHaveTextContent('Can’t reach');
  },
};

/** A sync failure is explained without exposing the server response. */
export const LastError: Story = {
  args: {
    status: {
      ...CONNECTED,
      lastError:
        'POST /api/query failed: 503 Service Unavailable (retrying in the background)',
    },
  },
};

/** The device is online but sync has stopped: asking again is the primary action. */
export const NotSyncing: Story = {
  args: {
    status: { ...CONNECTED, connection: 'disconnected', hasSynced: false },
  },
};

/** A long error containing a request URL stays private. */
export const LongError: Story = {
  args: {
    status: {
      ...CONNECTED,
      connection: 'disconnected',
      hasSynced: false,
      lastError:
        'POST https://api.example.test/api/query?cursor=01HZX4K9T2M7Q8R5V6W3Y1B0CD&limit=500 failed: 504 Gateway Timeout after 30000 ms (attempt 7 of 10, retrying in the background)',
    },
  },
  play: async ({ canvasElement }) => {
    const row = await within(canvasElement).findByTestId('sync-last-error');
    await expect(row).toHaveTextContent('Sync couldn’t finish');
    await expect(canvasElement).not.toHaveTextContent('api.example.test');
  },
};

/** "Sync now" asks the engine to refresh its queries. */
export const RetrySync: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('button', { name: 'Sync now' });
    await userEvent.click(target);
    await expect(args.onRetry).toHaveBeenCalledOnce();
    const answer = await screen.findByTestId('toast');
    await expect(answer).toHaveTextContent('Checked for updates');
  },
};
