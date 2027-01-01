import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { createCapacitorPlatform } from '@platform/device-capacitor-client/wall-capacitor';
import type { PlatformPorts } from '@product/app-root-client/wall-client-env';
import { createMobilePlatform } from '@product/ui-shell-client/browser-entry';
import { mobileLinkPolicy } from './mobile-links';

export async function createPlatformPorts(): Promise<
  PlatformPorts & {
    readonly checkForUpdates: () => Promise<unknown>;
    readonly notifyAppReady: () => void;
    readonly revealApp: () => void;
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
  };
}
