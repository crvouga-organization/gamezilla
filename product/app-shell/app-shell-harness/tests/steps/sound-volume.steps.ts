import { Given, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { openSettings } from '@product/test-world-harness/shell-actions';
import {
  setVolumeInSettings,
  volumeOfferedInSettings,
  volumeShownInSettings,
} from '@product/app-shell-harness/app-settings';

Given(
  '{actor} has set the volume to {int} percent in Settings',
  async (w, actor: Actor, percent: number) => {
    await w.s.apply(setVolumeInSettings, actor, percent);
  }
);

Then('{actor} is offered a volume in Settings', async (w, actor: Actor) => {
  await w.s.until((harness) => volumeOfferedInSettings(harness, actor), {
    pred: (offered) => offered === true,
  });
});

Then('{actor} is not offered a volume in Settings', async (w, actor: Actor) => {
  await w.s.until((harness) => volumeOfferedInSettings(harness, actor), {
    pred: (offered) => offered === false,
  });
});

Then(
  "{actor}'s volume is {int} percent",
  async (w, actor: Actor, percent: number) => {
    await w.s.apply(openSettings, actor);
    await w.s.until((harness) => volumeShownInSettings(harness, actor), {
      pred: (shown) => shown === `${String(percent)}%`,
    });
  }
);
