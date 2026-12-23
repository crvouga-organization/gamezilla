import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  registerAdPrivacyRefresh,
  setAdPrivacy,
} from '@libs/app-root-client-ts/ad-privacy';
import type { PlatformPorts } from '@libs/app-root-client-ts/wall-client-env';
import { webOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { createCapacitorPlatform } from '@pkgs/device-capacitor-client-ts/wall-capacitor';
import { createMobilePlatform } from '@pkgs/ui-shell-client-ts/browser-entry';
import { localLink } from './mobile-links';

export async function createPlatformPorts(): Promise<
  PlatformPorts & {
    readonly rewards: ReturnType<
      Awaited<ReturnType<typeof createCapacitorPlatform>>['nativeRewards']
    >;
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
    rewards: platform.nativeRewards(setAdPrivacy, registerAdPrivacyRefresh),
    hostedBillingAvailable: false,
    notifyAppReady: () => {
      void CapacitorUpdater.notifyAppReady();
    },
    revealApp: platform.revealApp,
  };
}
