import { type LiveTarget, readLocation } from '@apps/product-ts/live-browser';
import {
  type LiveDevices,
  navigateLiveDevice,
  openGuestDevice,
  requireDevice,
} from '@apps/product-ts/live-journey-devices';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@libs/auth-shared-ts/auth-storage-keys';
import {
  type JourneyHost,
  spaceLinkFromLocation,
} from '@libs/runtime-harness-ts/journey-types';
export function journeyNavigation(
  target: LiveTarget,
  devices: LiveDevices
): Pick<
  JourneyHost,
  | 'guestMember'
  | 'spaceLink'
  | 'copiedSpaceLink'
  | 'openLink'
  | 'openGuest'
  | 'reopen'
> {
  return {
    guestMember: async () => {
      const member = await requireDevice(devices.guest, 'guest').view.evaluate(
        `localStorage.getItem(${JSON.stringify(LAST_LOCAL_ACCOUNT_ID_KEY)})`
      );
      if (typeof member !== 'string' || member.length === 0)
        throw new Error('The guest has no active identity');
      return member;
    },
    copiedSpaceLink: async () => {
      const { view } = requireDevice(devices.host, 'device');
      const permission = {
        origin: new URL(target.webOrigin).origin,
        permission: { name: 'clipboard-read' },
      };
      await view.cdp('Browser.setPermission', {
        ...permission,
        setting: 'granted',
      });
      try {
        const path = await view.evaluate(
          '(async()=>{const url=new URL(await navigator.clipboard.readText(),location.origin);return url.origin===location.origin?url.pathname:null})()'
        );
        if (typeof path !== 'string')
          throw new Error('Copied link did not point at this app');
        return spaceLinkFromLocation(path);
      } finally {
        await view.cdp('Browser.setPermission', {
          ...permission,
          setting: 'prompt',
        });
      }
    },
    spaceLink: async () =>
      spaceLinkFromLocation(
        await readLocation(requireDevice(devices.host, 'device').view)
      ),
    openLink: (link) =>
      navigateLiveDevice(
        devices,
        requireDevice(devices.host, 'device'),
        new URL(link, target.webOrigin).href
      ),
    openGuest: (link) => openGuestDevice(target, devices, link),
    reopen: () =>
      navigateLiveDevice(devices, requireDevice(devices.host, 'device')),
  };
}
