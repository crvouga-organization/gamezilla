// @io-wall-ok timers
import type { RewardProvider } from './solid';

import { adBreak } from './wall-web-device';

export type WebRewardsOptions = {
  readonly isAdFree?: () => boolean;
  readonly personalizedAdsAllowed?: () => boolean;
};

type AdsenseQueue = unknown[] & {
  requestNonPersonalizedAds?: number;
};

function applyPrivacyPreference(personalizedAds: boolean): void {
  const host: Window & { adsbygoogle?: AdsenseQueue } = window;
  const queue = (host.adsbygoogle ??= []);
  queue.requestNonPersonalizedAds = personalizedAds ? 0 : 1;
}

function initialize(
  client: string,
  script: () => HTMLScriptElement,
  personalizedAds: boolean
) {
  return new Promise<void>((resolve, reject) => {
    applyPrivacyPreference(personalizedAds);
    const tag = script();
    tag.async = true;
    tag.crossOrigin = 'anonymous';
    tag.src =
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' +
      client;
    tag.dataset['adClient'] = client;
    if (!personalizedAds) {
      tag.dataset['npa'] = '1';
    }
    const timeout = window.setTimeout(() => {
      tag.remove();
      reject(new Error('Ads unavailable'));
    }, 15000);
    tag.onerror = () => {
      window.clearTimeout(timeout);
      tag.remove();
      reject(new Error('Ads unavailable'));
    };
    adBreak({
      preloadAdBreaks: 'on',
      sound: 'off',
      onReady: () => {
        window.clearTimeout(timeout);
        resolve();
      },
    });
    document.head.append(tag);
  });
}

export function webRewards(
  script: () => HTMLScriptElement,
  options?: WebRewardsOptions
): RewardProvider {
  let ready: Promise<void> | undefined;
  return {
    platform: 'web',
    async play(client: string) {
      if (options?.isAdFree?.() === true) {
        throw new Error('Ads disabled for ad-free account');
      }
      if (!/^ca-pub-\d{16}$/.test(client)) throw new Error('Invalid publisher');
      const personalizedAds = options?.personalizedAdsAllowed?.() === true;
      applyPrivacyPreference(personalizedAds);
      await (ready ??= initialize(client, script, personalizedAds).catch(
        (error) => {
          ready = undefined;
          throw error;
        }
      ));
      return requestReward(adBreak);
    },
  };
}
export function requestReward(
  place: (options: {
    type: 'reward';
    name: string;
    beforeReward: (show: () => void) => void;
    adViewed: () => void;
    adDismissed: () => void;
    adBreakDone: () => void;
  }) => void
) {
  return new Promise<void>((resolve, reject) => {
    let completed = false;
    place({
      type: 'reward',
      name: 'matched-games',
      beforeReward: (show: () => void) => show(),
      adViewed: () => {
        completed = true;
      },
      adDismissed: () => {
        completed = false;
      },
      adBreakDone: () =>
        completed ? resolve() : reject(new Error('Ad incomplete')),
    });
  });
}
