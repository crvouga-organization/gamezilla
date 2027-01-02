import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { createCapacitorPlatform } from '@platform/device-capacitor-client/wall-capacitor';
import type { LaunchIconVariant } from '@platform/ui-shared/app-icon';
import type { NativeUpdater } from '@product/app-root-client/mobile-live-updates';
import type { PlatformPorts } from '@product/app-root-client/wall-client-env';
import { createMobilePlatform } from '@product/ui-shell-client/browser-entry';
import { LAUNCH_ICON_VARIANT } from './launch-icon';
import { mobileLinkPolicy } from './mobile-links';

export async function createPlatformPorts(): Promise<
  PlatformPorts & {
    readonly updater: NativeUpdater & {
      readonly onReady: (ready: () => void) => () => void;
    };
    readonly notifyAppReady: () => void;
    readonly revealApp: () => void;
    readonly applyLaunchIcon: () => void;
  }
> {
  const platform = await createMobilePlatform(
    createCapacitorPlatform,
    mobileLinkPolicy()
  );
  return {
    ...platform,
    hostedBillingAvailable: false,
    updater: {
      check: () => CapacitorUpdater.triggerUpdateCheck(),
      next: () => CapacitorUpdater.getNextBundle(),
      restart: () => CapacitorUpdater.reload(),
      hold: () =>
        CapacitorUpdater.setMultiDelay({ delayConditions: [{ kind: 'kill' }] }),
      release: () => CapacitorUpdater.cancelDelay(),
      onReady: (ready) => {
        const listening = CapacitorUpdater.addListener(
          'updaterEvent',
          ({ type }) => {
            if (type === 'updateAvailable') ready();
          }
        ).catch(() => undefined);
        return () => void listening.then((handle) => handle?.remove());
      },
    },
    notifyAppReady: () => {
      void CapacitorUpdater.notifyAppReady();
    },
    revealApp: platform.revealApp,
    applyLaunchIcon: () => {
      const set = (
        platform as {
          launchIcon?: {
            setLaunchIcon: (v: LaunchIconVariant) => Promise<void>;
          };
        }
      ).launchIcon?.setLaunchIcon;
      if (set) void set(LAUNCH_ICON_VARIANT).catch(() => undefined);
    },
  };
}
