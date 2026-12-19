import { Capacitor } from '@capacitor/core';
import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

export type CapacitorRewardAdPort = {
  readonly platform: 'android' | 'ios';
  readonly play: (adId: string, ticket: string) => Promise<void>;
};

export type AdPrivacyHandle = {
  readonly open: () => Promise<void>;
};

type ConsentInfo = Awaited<ReturnType<typeof AdMob.requestConsentInfo>>;

function createPrivacyNotifier(
  onPrivacy: (choices: AdPrivacyHandle | null) => void
) {
  const handle: AdPrivacyHandle = {
    open: async () => {
      await AdMob.showPrivacyOptionsForm();
      const consent = await AdMob.requestConsentInfo();
      onPrivacy(
        consent.privacyOptionsRequirementStatus === 'REQUIRED' ? handle : null
      );
    },
  };
  return (info: ConsentInfo): void => {
    onPrivacy(
      info.privacyOptionsRequirementStatus === 'REQUIRED' ? handle : null
    );
  };
}

export function createCapacitorRewardAd(
  onPrivacy: (choices: AdPrivacyHandle | null) => void
): CapacitorRewardAdPort | undefined {
  const applyPrivacy = createPrivacyNotifier(onPrivacy);
  if (Capacitor.isPluginAvailable('AdMob')) {
    void AdMob.requestConsentInfo()
      .then(applyPrivacy)
      .catch(() => onPrivacy(null));
  }
  const platformName = Capacitor.getPlatform();
  if (platformName !== 'ios' && platformName !== 'android') return undefined;
  return {
    platform: platformName,
    async play(adId, ticket) {
      let consent = await AdMob.requestConsentInfo();
      if (
        consent.status === AdmobConsentStatus.REQUIRED &&
        consent.isConsentFormAvailable
      ) {
        consent = await AdMob.showConsentForm();
      }
      applyPrivacy(consent);
      if (!consent.canRequestAds) throw new Error('Ads unavailable');
      await AdMob.initialize();
      await AdMob.prepareRewardVideoAd({
        adId,
        ssv: { customData: ticket },
        npa: true,
      });
      await AdMob.showRewardVideoAd();
    },
  };
}
