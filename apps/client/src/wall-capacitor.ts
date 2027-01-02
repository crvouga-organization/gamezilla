import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { createCapacitorPlatform } from '@platform/device-capacitor-client/wall-capacitor';
import type { LaunchIconVariant } from '@platform/ui-shared/app-icon';
import type { PlatformPorts } from '@product/app-root-client/wall-client-env';
import { createMobilePlatform } from '@product/ui-shell-client/browser-entry';
import { LAUNCH_ICON_VARIANT } from './launch-icon';
import { mobileLinkPolicy } from './mobile-links';

export async function createPlatformPorts(): Promise<
  PlatformPorts & {
    readonly checkForUpdates: () => Promise<unknown>;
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
    checkForUpdates: () => CapacitorUpdater.triggerUpdateCheck(),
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
