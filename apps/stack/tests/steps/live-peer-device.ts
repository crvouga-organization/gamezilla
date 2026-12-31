import {
  type Device,
  emulateOffline,
  type LiveTarget,
  openDevice,
} from '@apps/stack/live-browser';
import {
  actOnLiveDevice,
  type LiveDevices,
  navigateLiveDevice,
  requireDevice,
} from '@apps/stack/live-journey-devices';
import { prepareCriticalJourneyAccess } from '@apps/stack/prepare-critical-journey-access';
import { takeSharedAddress } from '@apps/stack/share-live-space';
import {
  atTabShell,
  confirmSignedIn,
} from '@product/app-shell-harness/journey-gestures';
import type {
  JourneyAccess,
  JourneyPeerDevice,
} from '@product/app-shell-harness/journey-types';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';

export function liveJourneyPeerDevice(
  target: LiveTarget,
  devices: LiveDevices,
  signIn: (
    device: Device,
    continuationToken: string | undefined
  ) => Promise<string>,
  markSynthetic: (device: Device) => Promise<void>
): JourneyPeerDevice & { open: (access: JourneyAccess) => Promise<void> } {
  let continuationToken: string | undefined;
  const current = () => requireDevice(devices.guest, 'peer');
  const open = async (access: JourneyAccess): Promise<void> => {
    if (devices.guest !== null)
      throw new Error('The second device is already open');
    const device = await openDevice(target);
    devices.guest = device;
    devices.shown = device;
    await prepareCriticalJourneyAccess({
      access,
      launch: () => device.driver.launch(),
      waitForTabShell: () => atTabShell(device.driver),
      signIn: async () => {
        continuationToken = await signIn(device, continuationToken);
      },
      markSynthetic: () => markSynthetic(device),
    });
  };
  return {
    open,
    spaceLink: async () =>
      spaceLinkFromLocation(await takeSharedAddress(current())),
    reopen: () => navigateLiveDevice(devices, current()),
    offline: () => emulateOffline(current().view),
    online: async () => {
      await current().view.cdp('Network.emulateNetworkConditions', {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
    },
    anotherSignedInDevice: async (previousApp) => {
      if (continuationToken === undefined)
        throw new Error('The second person has not signed in');
      const previous = current();
      await actOnLiveDevice(
        devices,
        previous,
        confirmSignedIn,
        'confirmPreviousPeerAccount'
      );
      devices.guest = null;
      devices.shown = devices.host;
      if (previousApp === 'close') await previous.close();
      else devices.previousPeers.push(previous);
      await open('signed-in');
    },
  };
}
