import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

function requiresPrivacyOptions(
  info: Awaited<ReturnType<typeof AdMob.requestConsentInfo>>
): boolean {
  const status: string = info.privacyOptionsRequirementStatus;
  return status === 'REQUIRED';
}

type Privacy = { open: () => Promise<void> } | null;
export function createNativeRewards(
  setAdPrivacy: (v: Privacy) => void,
  platformName: string
):
  | {
      platform: 'ios' | 'android';
      play: (adId: string, ticket: string) => Promise<void>;
    }
  | undefined {
  async function open() {
    await AdMob.showPrivacyOptionsForm();
    const consent = await AdMob.requestConsentInfo();
    if (!requiresPrivacyOptions(consent)) setAdPrivacy(null);
  }
  function updatePrivacy(
    info: Awaited<ReturnType<typeof AdMob.requestConsentInfo>>
  ) {
    setAdPrivacy(requiresPrivacyOptions(info) ? { open } : null);
  }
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
