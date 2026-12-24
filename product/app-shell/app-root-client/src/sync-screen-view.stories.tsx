import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import { expect, fn, userEvent, within } from 'storybook/test';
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
    controls: { exclude: ['status', 'refusedChanges'] },
  },
  args: { status: CONNECTED, onRetry: fn() },
} satisfies Meta<typeof SyncScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Connected and caught up: the status reads "Up to date" and sync is a quiet action. */
export const Connected: Story = {};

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
    status: {
      ...CONNECTED,
      connection: 'disconnected',
      online: false,
      hasSynced: false,
    },
  },
};

/** The last sync failed: the status says so in plain words; the raw error sits in Details, selectable. */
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

/** A long error from the server wraps inside its row and stays selectable. */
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
};

/** "Sync now" asks the engine to refresh its queries. */
export const RetrySync: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('button', { name: 'Sync now' });
    await userEvent.click(target);
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
