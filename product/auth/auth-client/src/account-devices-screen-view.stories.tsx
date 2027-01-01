import { Handles } from '@product/test-ids-shared/handles';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PHONE, TABLET, WEB } from './account-device.example';
import { AccountDevicesScreenView } from './account-devices-screen-view';

const meta = {
  id: 'screens-account-devices',
  title: 'Screens/Account/Devices',
  component: AccountDevicesScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['devices', 'copy'] },
  },
  args: {
    status: 'ready',
    devices: [PHONE, WEB, TABLET],
    accountId: '3c9d2f10-0000-4000-8000-0000000000aa',
    syncFailed: false,
    onSignIn: fn(),
    onOpenDevice: fn(),
    copy: fn(async () => undefined),
    signingOutEverywhere: false,
    onSignOutEverywhere: fn(),
    onCancelSignOutEverywhere: fn(),
    onConfirmSignOutEverywhere: fn(async () => undefined),
  },
} satisfies Meta<typeof AccountDevicesScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every install on the account, this one first with its session. */
export const Populated: Story = {};

/** A guest has no devices to list: the way forward is signing in. */
export const SignedOut: Story = { args: { status: 'signedOut', devices: [] } };

/** The local copy is not ready to paint yet. */
export const Loading: Story = { args: { status: 'loading', devices: [] } };

/** Signed in, but no device row has synced yet. */
export const Empty: Story = { args: { devices: [] } };

/** The first sync failed: only this device is known, and the notice says so. */
export const SyncFailed: Story = {
  args: { devices: [PHONE], syncFailed: true, onRefresh: fn() },
  render: (args) => {
    const [refreshed, setRefreshed] = createSignal(false);
    return (
      <AccountDevicesScreenView
        status={args.status}
        accountId={args.accountId}
        onSignIn={args.onSignIn}
        onOpenDevice={args.onOpenDevice}
        copy={args.copy}
        signingOutEverywhere={args.signingOutEverywhere}
        onSignOutEverywhere={args.onSignOutEverywhere}
        onCancelSignOutEverywhere={args.onCancelSignOutEverywhere}
        onConfirmSignOutEverywhere={args.onConfirmSignOutEverywhere}
        devices={refreshed() ? [PHONE, WEB] : args.devices}
        syncFailed={!refreshed()}
        onRefresh={() => {
          args.onRefresh?.();
          setRefreshed(true);
        }}
      />
    );
  },
};

/** A long device name wraps in full; a long version clamps to one line. */
export const LongNames: Story = {
  args: {
    devices: [
      {
        ...PHONE,
        deviceName:
          'Avery’s extremely long named phone that keeps going and going',
        osVersion: '18.4.1 (22E252) beta release candidate',
      },
      WEB,
    ],
  },
};

/** Pressing a device opens its detail. */
export const OpenDevice: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.accountDevice(WEB.id))
    );
    await expect(args.onOpenDevice).toHaveBeenCalledWith(WEB.id);
  },
};

/** A long list: the remedy for an unknown device follows the last one. */
export const ManyDevices: Story = {
  args: {
    devices: [
      PHONE,
      WEB,
      {
        ...WEB,
        id: 'd4e5f6a7-0000-4000-8000-000000000004',
        osName: 'Windows',
        osVersion: '11',
      },
      {
        ...PHONE,
        id: 'e5f6a7b8-0000-4000-8000-000000000005',
        current: false,
        activeSessions: 0,
        latestSessionExpiresAt: null,
        deviceName: 'Living room iPad',
        deviceModelName: 'iPad Air',
        osName: 'iPadOS',
        lastSeenAt: '2026-08-14T09:30:00.000Z',
      },
      {
        ...WEB,
        id: 'f6a7b8c9-0000-4000-8000-000000000006',
        platform: 'android',
        osName: 'Android',
        osVersion: '15',
        deviceBrand: 'Google',
        deviceModelName: 'Pixel 9',
        lastSeenAt: '2026-06-01T17:20:00.000Z',
      },
      TABLET,
    ],
  },
};

/** "Sign out of all devices" on this screen opens the same confirmation. */
export const AskToSignOutEverywhere: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.accountSignOutEverywhere)
    );
    await expect(args.onSignOutEverywhere).toHaveBeenCalledOnce();
  },
};

/** The confirmation says every device, this one included, is signed out. */
export const ConfirmSignOutEverywhere: Story = {
  args: { signingOutEverywhere: true },
};
