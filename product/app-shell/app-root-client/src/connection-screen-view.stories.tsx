import { expect, fn, screen, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ConnectionScreenView } from './connection-screen-view';

const meta = {
  id: 'screens-settings-connection',
  title: 'Screens/Settings/Connection',
  component: ConnectionScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    cause: 'connected',
    lastSyncedAtMs: Date.UTC(2026, 10, 2, 18, 30),
    perfEnabled: false,
    onNavigate: fn(),
    onCheckAgain: fn(async () => 'connected' as const),
    onWorkOnline: fn(),
  },
} satisfies Meta<typeof ConnectionScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The service is reachable. Delivery of individual changes is separate. */
export const Connected: Story = {};

/** Reachability is being probed; the dot is pending. */
export const Checking: Story = {
  args: { cause: 'checking' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const status = canvas.getByText('Checking…', {
      selector: '[role="status"]',
    });
    await expect(status).toHaveAttribute('aria-live', 'polite');
    const check = canvas.getByTestId('connection-check-again');
    await expect(check).toHaveAttribute('aria-busy', 'true');
    await expect(check).toBeDisabled();
  },
};

/** The person chose Work offline: the way back, "Work online", replaces "Check again". */
export const WorkingOffline: Story = { args: { cause: 'workingOffline' } };

/** The device has no network: check Wi-Fi or mobile data. */
export const DeviceOffline: Story = { args: { cause: 'deviceOffline' } };

/** The device is online but the product is out of reach — not their doing. */
export const Unreachable: Story = { args: { cause: 'unreachable' } };

/** A device that has never reached the product says "Not yet". */
export const NeverConnected: Story = {
  args: { cause: 'unreachable', lastSyncedAtMs: null },
};

/** "Check again" probes the product once more. */
export const CheckAgain: Story = {
  args: { cause: 'unreachable' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('button', { name: 'Check again' });
    await userEvent.click(target);
    await expect(args.onCheckAgain).toHaveBeenCalledOnce();
    const answer = await screen.findByTestId('toast');
    await expect(answer).toHaveTextContent('Connected');
  },
};

/** "Work online" ends the choice to work offline from where it is explained. */
export const WorkOnline: Story = {
  args: { cause: 'workingOffline' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole('button', { name: 'Work online' });
    await userEvent.click(target);
    await expect(args.onWorkOnline).toHaveBeenCalledOnce();
  },
};

export const OpenSync: Story = {
  play: async ({ args, canvasElement }) => {
    const sync = await within(canvasElement).findByText('Sync');
    await userEvent.click(sync);
    await expect(args.onNavigate).toHaveBeenCalledWith('/more/sync');
  },
};

/** A host without an online action cannot probe while working offline. */
export const OfflineWithoutWorkOnline: Story = {
  args: {
    cause: 'workingOffline',
    lastSyncedAtMs: null,
  },
  render: (args) => (
    <ConnectionScreenView
      cause={args.cause}
      lastSyncedAtMs={args.lastSyncedAtMs}
      perfEnabled={args.perfEnabled}
      onNavigate={args.onNavigate}
      onCheckAgain={args.onCheckAgain}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Check again' })
    ).toBeDisabled();
    await expect(
      canvas.queryByRole('button', { name: 'Work online' })
    ).toBeNull();
  },
};
