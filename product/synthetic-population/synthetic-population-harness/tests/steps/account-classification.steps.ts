import { expect } from 'bun:test';
import { Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  accountAutomationShown,
  openSyntheticPopulationGame,
} from '@product/synthetic-population-harness/account-classification-actions';

When(
  '{actor} opens multiplayer {string}',
  async (w, actor: Actor, game: string) => {
    await w.s.apply(openSyntheticPopulationGame, actor, game);
  }
);
Then(
  '{actor} sees {string} identified as a Synthetic User',
  async (w, actor: Actor, name: string) => {
    await w.s.until(
      (s) => accountAutomationShown(s, actor, name.toLowerCase()),
      {
        pred: Boolean,
        maxMs: 15_000,
      }
    );
  }
);
Then(
  '{actor} sees {actor} without Synthetic User identification',
  async (w, actor: Actor, subject: Actor) => {
    expect(await w.s.read(accountAutomationShown, actor, subject)).toBe(false);
  }
);
