import { expect } from 'bun:test';
import { ordinaryAttemptTitles } from '@product/game-puzzle-harness/attempt-observations';
import { arrangePublishedContent } from '@product/game-puzzle-harness/content-publication-actions';
import {
  changeGameRules,
  resumeAttemptThroughScreen,
  toldRulesChanged,
} from '@product/game-puzzle-harness/edition-rules-actions';
import { rememberedPositionRestored } from '@product/game-puzzle-harness/puzzle-pack-progress-observations';
import { Given, Then, When } from './world';

Given(
  "Alice has published the puzzle {string} after the game's rules changed",
  async (w, title: string) => {
    await w.s.apply(changeGameRules);
    await w.s.apply(arrangePublishedContent, title);
  }
);

Given(
  "Alice has published the puzzle {string} before the game's rules changed",
  async (w, title: string) => {
    await w.s.apply(arrangePublishedContent, title);
    await w.s.apply(changeGameRules);
  }
);

Given(
  'the game\'s rules have changed since "River" was published',
  async (w) => {
    await w.s.apply(changeGameRules);
  }
);

When("the game's rules change", async (w) => {
  await w.s.apply(changeGameRules);
});

When('Bob resumes his saved attempt at "River"', async (w) => {
  await w.s.apply(resumeAttemptThroughScreen, 'bob:phone');
});

Then(
  'Bob is told that puzzle needs a version of the app with its rules',
  async (w) => {
    expect(await w.s.read(toldRulesChanged, 'bob:phone')).toBe(true);
  }
);

Then("Bob's saved attempt at {string} is kept", async (w, title: string) => {
  expect(await w.s.read(ordinaryAttemptTitles, 'bob:phone')).toContain(title);
  expect(await w.s.read(rememberedPositionRestored, 'bob:phone')).toBe(true);
});
