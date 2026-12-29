import { expect } from 'bun:test';
import { joinFromPrompt } from '@product/spaces-harness/space-actions';
import { letTimePass } from '@product/test-world-harness/actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import {
  askedToPlayShown,
  askToPlay,
  letNobodyAskToPlay,
  openAskToPlay,
  playOffered,
} from './ask-to-play';
import { sameActor } from './friend-step-sequences';
import { openPersonFromSearch } from './person-actions';

const SECOND_MS = 1_000;
const PROFILE_SETTLES_MS = 5 * SECOND_MS;

When('{actor} asks {actor} to play', async (w, actor: Actor, friend: Actor) => {
  await w.s.apply(askToPlay, actor, friend);
});

Given(
  "{actor} has asked {actor} to play from {actor}'s profile",
  async (w, actor: Actor, friend: Actor, whose: Actor) => {
    sameActor(friend, whose, 'has asked … to play from profile');
    await w.s.apply(openPersonFromSearch, actor, friend);
    await w.s.apply(askToPlay, actor, friend);
  }
);

Given('{actor} lets nobody ask them to play', async (w, actor: Actor) => {
  await w.s.apply(letNobodyAskToPlay, actor);
});

When(
  "{actor} joins {actor}'s space from their inbox",
  async (w, actor: Actor, host: Actor) => {
    await w.s.until((s) => askedToPlayShown(s, actor, host), {
      maxMs: 15 * SECOND_MS,
    });
    await w.s.apply(openAskToPlay, actor, host);
    await w.s.apply(joinFromPrompt, actor);
  }
);

Then(
  "{actor}'s inbox shows that {actor} asked them to play within {int} seconds",
  async (w, actor: Actor, host: Actor, seconds: number) => {
    await w.s.until((s) => askedToPlayShown(s, actor, host), {
      maxMs: seconds * SECOND_MS,
    });
  }
);

Then(
  "{actor}'s inbox does not show that {actor} asked them to play",
  async (w, actor: Actor, host: Actor) => {
    expect(await w.s.read(askedToPlayShown, actor, host)).toBe(false);
  }
);

Then(
  '{actor} cannot ask {actor} to play',
  async (w, actor: Actor, friend: Actor) => {
    await w.s.apply(letTimePass, PROFILE_SETTLES_MS);
    expect(await w.s.read(playOffered, actor, friend)).toBe(false);
  }
);
