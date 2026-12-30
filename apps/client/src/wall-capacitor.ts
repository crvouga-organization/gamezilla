import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { createCapacitorPlatform } from '@platform/device-capacitor-client/wall-capacitor';
import type { PlatformPorts } from '@product/app-root-client/wall-client-env';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { createMobilePlatform } from '@product/ui-shell-client/browser-entry';
import { localLink } from './mobile-links';

export async function createPlatformPorts(): Promise<
  PlatformPorts & {
    readonly notifyAppReady: () => void;
    readonly revealApp: () => void;
  }
> {
  const origin = webOrigin();
  const platform = await createMobilePlatform(createCapacitorPlatform, {
    callbackUrl: origin + '/sso-callback',
    route: (href) => localLink(href, origin),
  });
  return {
    ...platform,
    hostedBillingAvailable: false,
    notifyAppReady: () => {
      void CapacitorUpdater.notifyAppReady();
    },
    revealApp: platform.revealApp,
  };
}
