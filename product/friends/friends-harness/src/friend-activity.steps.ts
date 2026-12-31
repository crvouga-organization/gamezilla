import { expect } from 'bun:test';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  askFromActivity,
  completeLesson,
  hideActivity,
  recentInvitation,
  recentLesson,
} from './friend-activity';

Given('{actor} has completed a lesson', async (w, actor: Actor) => {
  await w.s.apply(completeLesson, actor);
});

Given('{actor} hides their activity', async (w, actor: Actor) => {
  await w.s.apply(hideActivity, actor);
});

Then(
  "{actor} sees {actor}'s completed lesson in recent activity",
  async (w, actor: Actor, friend: Actor) => {
    await w.s.until((s) => recentLesson(s, actor, friend), { maxMs: 15_000 });
  }
);

Then(
  '{actor} sees no recent activity for {actor}',
  async (w, actor: Actor, friend: Actor) => {
    await w.s.apply(letTimePass, 5_000);
    expect(await w.s.read(recentLesson, actor, friend)).toBe(false);
    expect(await w.s.read(recentInvitation, actor, friend)).toBe(false);
  }
);

When(
  '{actor} asks {actor} to play from recent activity',
  async (w, actor: Actor, friend: Actor) => {
    await w.s.apply(askFromActivity, actor, friend);
  }
);

Then(
  '{actor} cannot ask {actor} to play from recent activity',
  async (w, actor: Actor, friend: Actor) => {
    expect(await w.s.read(recentInvitation, actor, friend)).toBe(false);
  }
);
