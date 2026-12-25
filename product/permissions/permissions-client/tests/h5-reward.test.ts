import { afterEach, expect, test } from 'bun:test';
import {
  requestReward,
  webRewards,
} from '@platform/device-client/wall-h5-reward';

afterEach(() => {
  for (const tag of document.head.querySelectorAll('script[data-ad-client]')) {
    tag.remove();
  }
  Reflect.deleteProperty(window, 'adsbygoogle');
});

test('the H5 placement finishes only after a viewed reward and a closed break', async () => {
  let shown = 0;
  await requestReward((ad) => {
    expect(ad.type).toBe('reward');
    ad.beforeReward(() => shown++);
    ad.adViewed();
    ad.adBreakDone();
  });
  expect(shown).toBe(1);
  await expect(
    requestReward((ad) => {
      ad.adDismissed();
      ad.adBreakDone();
    })
  ).rejects.toThrow();
  await expect(requestReward((ad) => ad.adBreakDone())).rejects.toThrow();
});

test('webRewards never injects adsbygoogle eagerly or for ad-free users, and defaults to non-personalized ads', async () => {
  let created = 0;
  const adFreeProvider = webRewards(
    () => {
      created++;
      return document.createElement('script');
    },
    { isAdFree: () => true }
  );
  expect(created).toBe(0);
  await expect(
    adFreeProvider.play('ca-pub-1234567890123456', 'ticket-1')
  ).rejects.toThrow('Ads disabled for ad-free account');
  expect(created).toBe(0);
  expect(document.head.querySelector('script[data-ad-client]')).toBeNull();

  const tags: HTMLScriptElement[] = [];
  const freeProvider = webRewards(() => {
    const el = document.createElement('script');
    tags.push(el);
    return el;
  });
  expect(tags).toHaveLength(0);

  type AdBreakEntry = {
    readonly onReady?: () => void;
    readonly type?: string;
    readonly beforeReward?: (show: () => void) => void;
    readonly adViewed?: () => void;
    readonly adBreakDone?: () => void;
  };
  const queue: AdBreakEntry[] & {
    requestNonPersonalizedAds?: number;
  } = [];
  const origPush = queue.push.bind(queue);
  queue.push = (...items: AdBreakEntry[]) => {
    const result = origPush(...items);
    for (const item of items) {
      item.onReady?.();
      if (item.type === 'reward') {
        item.beforeReward?.(() => undefined);
        item.adViewed?.();
        item.adBreakDone?.();
      }
    }
    return result;
  };
  Reflect.set(window, 'adsbygoogle', queue);

  await freeProvider.play('ca-pub-1234567890123456', 'ticket-2');
  expect(tags).toHaveLength(1);
  expect(tags[0]?.dataset['npa']).toBe('1');
  expect(queue.requestNonPersonalizedAds).toBe(1);
});
