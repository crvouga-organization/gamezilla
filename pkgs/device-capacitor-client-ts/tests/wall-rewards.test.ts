import { expect, mock, test } from 'bun:test';
import { AdmobConsentStatus } from '@capacitor-community/admob';
import { createNativeRewards } from '../src/wall-rewards';

type ConsentInfo = {
  readonly status: AdmobConsentStatus;
  readonly isConsentFormAvailable: boolean;
  readonly canRequestAds: boolean;
  readonly privacyOptionsRequirementStatus: 'REQUIRED' | 'NOT_REQUIRED';
};

function createAdMobStub(overrides?: {
  readonly requestConsentInfo?: () => Promise<ConsentInfo>;
  readonly showConsentForm?: () => Promise<ConsentInfo>;
}) {
  const defaultConsent: ConsentInfo = {
    status: AdmobConsentStatus.OBTAINED,
    isConsentFormAvailable: false,
    canRequestAds: true,
    privacyOptionsRequirementStatus: 'NOT_REQUIRED',
  };
  return {
    initialize: mock(async () => undefined),
    prepareRewardVideoAd: mock(async () => ({
      adUnitId: 'ca-app-pub-test/unit',
    })),
    requestConsentInfo: mock(
      overrides?.requestConsentInfo ?? (async () => defaultConsent)
    ),
    showConsentForm: mock(
      overrides?.showConsentForm ?? (async () => defaultConsent)
    ),
    showPrivacyOptionsForm: mock(async () => undefined),
    showRewardVideoAd: mock(async () => ({ type: 'games', amount: 3 })),
  };
}

test('createNativeRewards does not query UMP consent at startup and refreshes on demand', async () => {
  const adMob = createAdMobStub({
    requestConsentInfo: async () => ({
      status: AdmobConsentStatus.REQUIRED,
      isConsentFormAvailable: true,
      canRequestAds: true,
      privacyOptionsRequirementStatus: 'REQUIRED',
    }),
  });
  let privacy: { readonly open: () => Promise<void> } | null = null;
  let refresh: (() => void) | undefined;

  const rewards = createNativeRewards(
    (next) => {
      privacy = next;
    },
    'ios',
    (fn) => {
      refresh = fn;
    },
    adMob
  );

  expect(rewards?.platform).toBe('ios');
  expect(adMob.requestConsentInfo).not.toHaveBeenCalled();
  expect(privacy).toBeNull();
  expect(refresh).toBeDefined();

  refresh?.();
  refresh?.();
  await Promise.resolve();
  await Promise.resolve();

  expect(adMob.requestConsentInfo).toHaveBeenCalledTimes(1);
  expect(privacy).not.toBeNull();
});

test('play requests consent, shows the form when required, and plays the rewarded ad', async () => {
  const requiredConsent: ConsentInfo = {
    status: AdmobConsentStatus.REQUIRED,
    isConsentFormAvailable: true,
    canRequestAds: false,
    privacyOptionsRequirementStatus: 'REQUIRED',
  };
  const obtainedConsent: ConsentInfo = {
    status: AdmobConsentStatus.OBTAINED,
    isConsentFormAvailable: true,
    canRequestAds: true,
    privacyOptionsRequirementStatus: 'REQUIRED',
  };
  const adMob = createAdMobStub({
    requestConsentInfo: async () => requiredConsent,
    showConsentForm: async () => obtainedConsent,
  });
  let privacy: { readonly open: () => Promise<void> } | null = null;

  const rewards = createNativeRewards(
    (next) => {
      privacy = next;
    },
    'ios',
    undefined,
    adMob
  );
  expect(adMob.requestConsentInfo).not.toHaveBeenCalled();

  await rewards?.play('ca-app-pub-test/unit', 'ticket-1');

  expect(adMob.requestConsentInfo).toHaveBeenCalledTimes(1);
  expect(adMob.showConsentForm).toHaveBeenCalledTimes(1);
  expect(adMob.initialize).toHaveBeenCalledTimes(1);
  expect(adMob.prepareRewardVideoAd).toHaveBeenCalledWith({
    adId: 'ca-app-pub-test/unit',
    ssv: { customData: 'ticket-1' },
    npa: true,
  });
  expect(adMob.showRewardVideoAd).toHaveBeenCalledTimes(1);
  expect(privacy).not.toBeNull();
});

test('non-native platform clears registered refresh callback and returns undefined', () => {
  const adMob = createAdMobStub();
  let registered: (() => void) | undefined = () => undefined;
  const rewards = createNativeRewards(
    () => undefined,
    'web',
    (fn) => {
      registered = fn;
    },
    adMob
  );
  expect(rewards).toBeUndefined();
  expect(registered).toBeUndefined();
  expect(adMob.requestConsentInfo).not.toHaveBeenCalled();
});
