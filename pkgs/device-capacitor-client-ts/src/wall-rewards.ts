import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

type Privacy = { readonly open: () => Promise<void> } | null;
type AdMobConsentClient = Pick<
  typeof AdMob,
  | 'initialize'
  | 'prepareRewardVideoAd'
  | 'requestConsentInfo'
  | 'showConsentForm'
  | 'showPrivacyOptionsForm'
  | 'showRewardVideoAd'
>;

export function createNativeRewards(
  setAdPrivacy: (v: Privacy) => void,
  platformName: string,
  registerRefresh?: (refresh: (() => void) | undefined) => void,
  adMob: AdMobConsentClient = AdMob
):
  | {
      platform: 'ios' | 'android';
      play: (adId: string, ticket: string) => Promise<void>;
    }
  | undefined {
  async function open() {
    await adMob.showPrivacyOptionsForm();
    const consent = await adMob.requestConsentInfo();
    if (consent.privacyOptionsRequirementStatus !== 'REQUIRED')
      setAdPrivacy(null);
  }
  function updatePrivacy(
    info: Awaited<ReturnType<typeof adMob.requestConsentInfo>>
  ) {
    setAdPrivacy(
      info.privacyOptionsRequirementStatus === 'REQUIRED' ? { open } : null
    );
  }
  let refreshInFlight: Promise<void> | undefined;
  function refresh() {
    if (refreshInFlight !== undefined) return;
    refreshInFlight = adMob
      .requestConsentInfo()
      .then(updatePrivacy)
      .catch(() => setAdPrivacy(null))
      .finally(() => {
        refreshInFlight = undefined;
      });
  }

  if (platformName === 'ios' || platformName === 'android') {
    registerRefresh?.(refresh);
    return {
      platform: platformName,
      async play(adId: string, ticket: string) {
        let consent = await adMob.requestConsentInfo();
        if (
          consent.status === AdmobConsentStatus.REQUIRED &&
          consent.isConsentFormAvailable
        )
          consent = await adMob.showConsentForm();
        updatePrivacy(consent);
        if (!consent.canRequestAds) throw new Error('Ads unavailable');
        await adMob.initialize();
        await adMob.prepareRewardVideoAd({
          adId,
          ssv: { customData: ticket },
          npa: true,
        });
        await adMob.showRewardVideoAd();
      },
    };
  }
  registerRefresh?.(undefined);
  return undefined;
}
