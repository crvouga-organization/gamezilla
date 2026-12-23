import { expect } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { deviceRange } from '@pkgs/matchmaking-root-harness-ts/devices';
import {
  changeRange,
  stop,
} from '@pkgs/matchmaking-root-harness-ts/matchmaking-actions';
import { lastUpdate } from '@pkgs/matchmaking-root-harness-ts/observations';
import { expectUpdate } from '@pkgs/matchmaking-root-harness-ts/result-guards';
import { waitsForMatch } from './matchmaking.steps';
import type { MatchmakingSteps } from './world';
import { Given, repeatFirst, Then, When } from './world';

Given(
  '{actor} is waiting with a range of {int} points',
  async (w, person: string, range: number) =>
    waitsForMatch(w, person, { range })
);

Given(
  '{actor} is waiting with a range of {int} points and has waited {int} seconds',
  async (w, person: string, range: number, seconds: number) => {
    await waitsForMatch(w, person, { range });
    await w.s.advanceTime(seconds * 1000);
  }
);
Given(
  '{actor} and {actor} are waiting with ratings {int} points apart',
  async (w, a: string, b: string, difference: number) => {
    await waitsForMatch(w, a, { rating: 1000, range: 200 });
    await waitsForMatch(w, b, { rating: 1000 + difference, range: 200 });
  }
);
Given(
  '{actor} and {actor} have growing ranges and ratings {int} points apart',
  async (w, a: string, b: string, difference: number) => {
    await waitsForMatch(w, a, { rating: 1000, range: -1 });
    await waitsForMatch(w, b, { rating: 1000 + difference, range: -1 });
  }
);
Given(
  'both accept nobody more than {int} points away',
  async (w, range: number) => {
    for (const person of ['alice', 'bob'])
      await w.s.apply(changeRange, { person, range });
  }
);
Given('both have been waiting for {int} seconds', async (w, seconds: number) =>
  w.s.advanceTime(seconds * 1000)
);
When('{int} second(s) pass(es)', async (w, seconds: number) =>
  w.s.advanceTime(seconds * 1000)
);
When('a day passes', async (w) => w.s.advanceTime(86_400_000));

async function growingStopped(
  w: MatchmakingSteps,
  person: string,
  seconds: number
): Promise<void> {
  await waitsForMatch(w, person, { rating: 1000, range: -1 });
  await w.s.advanceTime(seconds * 1000);
  await w.s.apply(stop, { person });
}
Given('{actor} stopped a growing wait after {int} seconds', growingStopped);
Given('{actor} has a new growing wait', async (w, person: string) =>
  waitsForMatch(w, person, { rating: 1000, range: -1 })
);
When('{actor} waits with a growing range again', async (w, person: string) =>
  waitsForMatch(w, person, { rating: 1000, range: -1 })
);
Given(
  '{actor} is waiting with a rating {int} points above Alice',
  async (w, person: string, points: number) =>
    waitsForMatch(w, person, { rating: 1000 + points, range: -1 })
);

When(
  '{actor} narrows her/his range to {int} points',
  async (w, person: string, range: number) =>
    w.s.apply(changeRange, { person, range })
);
Given(
  '{actor} narrowed her/his range to {int} points',
  async (w, person: string, range: number) =>
    w.s.apply(changeRange, { person, range })
);
Given(
  '{actor} widened her/his waiting range to {int} points',
  async (w, person: string, range: number) => {
    await waitsForMatch(w, person, { range: 5 });
    await w.s.apply(changeRange, { person, range });
  }
);
Given(
  '{actor} then narrowed the same wait to {int} points',
  async (w, person: string, range: number) =>
    w.s.apply(changeRange, { person, range })
);
When('{actor} repeats that range change', async (w, person: string) =>
  repeatFirst(w, person, 'change')
);
When(
  '{actor} repeats her/his earlier wide range change',
  async (w, person: string) => repeatFirst(w, person, 'change')
);
Given('{actor} stopped her/his earlier wait', async (w, person: string) => {
  await waitsForMatch(w, person, { range: 5 });
  await w.s.apply(stop, { person });
});
When(
  '{actor} widens the range of her/his earlier wait to {int} points',
  async (w, person: string, range: number) =>
    w.s.apply(changeRange, {
      person,
      range,
      participantId: present(
        w.firstWaits.get(person),
        'w.firstWaits.get(person)'
      ),
    })
);
When(
  '{actor} changes her/his range to a growing range',
  async (w, person: string) => w.s.apply(changeRange, { person, range: -1 })
);

Then(
  '{actor} accepts nobody more than {int} points away',
  async (w, person: string, points: number) =>
    expect(await w.s.read(deviceRange, { person })).toBe(points)
);
Then(
  '{actor} accepts anyone within {int} points',
  async (w, person: string, points: number) =>
    expect(await w.s.read(deviceRange, { person })).toBe(points)
);
Then(
  '{actor} cannot be matched with someone {int} points away',
  async (w, person: string, points: number) =>
    expect(await w.s.read(deviceRange, { person })).toBeLessThan(points)
);
Then('Alice is told that earlier change already counted', async (w) => {
  expect(expectUpdate(await w.s.read(lastUpdate, 'alice')).updated).toBe(true);
});
