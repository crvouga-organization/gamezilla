import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { createCapacitorPlatform } from '@platform/device-capacitor-client/wall-capacitor';
import {
  registerAdPrivacyRefresh,
  setAdPrivacy,
} from '@product/app-root-client/ad-privacy';
import type { PlatformPorts } from '@product/app-root-client/wall-client-env';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { createMobilePlatform } from '@product/ui-shell-client/browser-entry';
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
