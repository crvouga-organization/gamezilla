import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

type Privacy = { open: () => Promise<void> } | null;
export function createNativeRewards(
  setAdPrivacy: (v: Privacy) => void,
  platformName: string,
  available: boolean
):
  | {
      platform: 'ios' | 'android';
      play: (adId: string, ticket: string) => Promise<void>;
    }
  | undefined {
  async function open() {
    await AdMob.showPrivacyOptionsForm();
    const consent = await AdMob.requestConsentInfo();
    if (consent.privacyOptionsRequirementStatus !== 'REQUIRED')
      setAdPrivacy(null);
  }
  function updatePrivacy(
    info: Awaited<ReturnType<typeof AdMob.requestConsentInfo>>
  ) {
    setAdPrivacy(
      info.privacyOptionsRequirementStatus === 'REQUIRED' ? { open } : null
    );
  }
  if (!available) return undefined;
  void AdMob.requestConsentInfo()
    .then(updatePrivacy)
    .catch(() => setAdPrivacy(null));

  if (platformName === 'ios' || platformName === 'android')
    return {
      platform: platformName,
      async play(adId: string, ticket: string) {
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
    };
  return undefined;
}
