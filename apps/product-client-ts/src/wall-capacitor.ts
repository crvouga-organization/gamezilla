import { Capacitor } from '@capacitor/core';
import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { setAdPrivacy } from '@libs/app-root-client-ts/ad-privacy';
import type { PlatformPorts } from '@libs/app-root-client-ts/wall-client-env';
import { registerRewardProvider } from '@libs/game-matchmaking-client-ts/reward-provider';
import { webOrigin } from '@libs/product-identity-shared-ts/brand-hosts';
import { createCapacitorPlatform } from '@pkgs/device-capacitor-client-ts/wall-capacitor';
import { createMobilePlatform } from '@pkgs/ui-shell-client-ts/browser-entry';
import { localLink } from './mobile-links';

function updatePrivacy(
  info: Awaited<ReturnType<typeof AdMob.requestConsentInfo>>
) {
  setAdPrivacy(
    info.privacyOptionsRequirementStatus === 'REQUIRED'
      ? {
          open: async () => {
            await AdMob.showPrivacyOptionsForm();
            const consent = await AdMob.requestConsentInfo();
            updatePrivacy(consent);
          },
        }
      : null
  );
}
export async function createPlatformPorts(): Promise<
  PlatformPorts & {
    readonly notifyAppReady: () => void;
    readonly revealApp: () => void;
  }
> {
  if (Capacitor.isPluginAvailable('AdMob'))
    void AdMob.requestConsentInfo()
      .then(updatePrivacy)
      .catch(() => setAdPrivacy(null));
  const platformName = Capacitor.getPlatform();
  if (platformName === 'ios' || platformName === 'android')
    registerRewardProvider({
      platform: platformName,
      async play(adId, ticket) {
        let consent = await AdMob.requestConsentInfo();
        if (
          consent.status === AdmobConsentStatus.REQUIRED &&
          consent.isConsentFormAvailable
        )
          consent = await AdMob.showConsentForm();
        updatePrivacy(consent);
        if (!consent.canRequestAds) throw new Error('Ads unavailable');
        await AdMob.initialize();
        await AdMob.prepareRewardVideoAd({
          adId,
          ssv: { customData: ticket },
          npa: true,
        });
        await AdMob.showRewardVideoAd();
      },
    });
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
