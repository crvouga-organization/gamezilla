import { type Accessor, createMemo } from 'solid-js';
import { useSignInState } from './access-facts';
import type { AccountDeviceView } from './account-device-view';
import { useAccountDevices } from './use-account-devices';
import { useMyAccountId } from './use-current-user';

export type AccountDevice = {
  readonly isLoading: Accessor<boolean>;
  readonly device: Accessor<AccountDeviceView | null>;
};

export function useAccountDevice(deviceId: Accessor<string>): AccountDevice {
  // A device row can outlive its membership. Saved links follow the same
  // signed-in roster as Devices, including its current-device fallback.
  const signedIn = useSignInState();
  const account = useMyAccountId();
  const owner = createMemo(() => (signedIn() ? account() : null));
  const roster = useAccountDevices(owner);
  const isLoading = () =>
    signedIn() === null || (owner() !== null && roster.isLoading());
  const device = createMemo(() => {
    if (owner() === null || isLoading()) return null;
    const id = deviceId();
    return roster.devices().find((row) => row.id === id) ?? null;
  });
  return { isLoading, device };
}
