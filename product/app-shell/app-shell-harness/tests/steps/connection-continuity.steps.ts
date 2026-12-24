import { expect } from 'bun:test';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { openSettings } from '@product/test-world-harness/shell-actions';
import { readSoundsOn } from '@product/test-world-harness/sounds-preference';
import {
  localSoundChoiceUsable,
  turnSoundsOnInPlace,
} from '@product/app-shell-harness/local-preference-continuity';

Given('{actor} has opened Settings', async (w, actor: Actor) => {
  await w.s.apply(openSettings, actor);
});

When(
  '{actor} enables sounds in Settings while offline',
  async (w, actor: Actor) => {
    await w.s.apply(turnSoundsOnInPlace, actor);
  }
);

Then("{actor}'s sounds are on", async (w, actor: Actor) => {
  await w.s.until((s) => readSoundsOn(s, actor), {
    pred: (on) => on,
  });
});

Then(
  '{actor} is not asked to wait for a connection',
  async (w, actor: Actor) => {
    expect(await w.s.read(localSoundChoiceUsable, actor)).toBe(true);
  }
);
