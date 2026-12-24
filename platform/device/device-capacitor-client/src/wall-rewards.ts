import { AdMob, AdmobConsentStatus } from '@capacitor-community/admob';

type Privacy = { readonly open: () => Promise<void> } | null;
type ConsentSnapshot = {
  readonly status: AdmobConsentStatus;
  readonly isConsentFormAvailable?: boolean | undefined;
  readonly canRequestAds?: boolean | undefined;
  readonly privacyOptionsRequirementStatus?: string | undefined;
};
type AdMobConsentClient = {
  readonly initialize: () => Promise<void>;
  readonly prepareRewardVideoAd: (options: {
    readonly adId: string;
    readonly ssv: { readonly customData: string };
    readonly npa: boolean;
  }) => Promise<unknown>;
  readonly requestConsentInfo: () => Promise<ConsentSnapshot>;
  readonly showConsentForm: () => Promise<ConsentSnapshot>;
  readonly showPrivacyOptionsForm: () => Promise<void>;
  readonly showRewardVideoAd: () => Promise<unknown>;
};

function createPrivacyController(
  setAdPrivacy: (v: Privacy) => void,
  adMob: AdMobConsentClient
) {
  async function open() {
    await adMob.showPrivacyOptionsForm();
    const consent = await adMob.requestConsentInfo();
    if (consent.privacyOptionsRequirementStatus !== 'REQUIRED')
      setAdPrivacy(null);
  }
  function update(info: ConsentSnapshot) {
    setAdPrivacy(
      info.privacyOptionsRequirementStatus === 'REQUIRED' ? { open } : null
    );
  }
  let inFlight: Promise<void> | undefined;
  function refresh() {
    if (inFlight !== undefined) return;
    inFlight = adMob
      .requestConsentInfo()
      .then(update)
      .catch(() => setAdPrivacy(null))
      .finally(() => {
        inFlight = undefined;
      });
  }
  return { update, refresh };
}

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
  if (platformName !== 'ios' && platformName !== 'android') {
    registerRefresh?.(undefined);
    return undefined;
  }
  const privacy = createPrivacyController(setAdPrivacy, adMob);
  registerRefresh?.(privacy.refresh);
  return {
    platform: platformName,
    async play(adId: string, ticket: string) {
      let consent = await adMob.requestConsentInfo();
      if (
        consent.status === AdmobConsentStatus.REQUIRED &&
        consent.isConsentFormAvailable
      )
        consent = await adMob.showConsentForm();
      privacy.update(consent);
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
