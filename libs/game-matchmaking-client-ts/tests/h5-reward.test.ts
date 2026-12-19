import { expect, test } from 'bun:test';
import { requestReward } from '@pkgs/device-client-ts/wall-h5-reward';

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
