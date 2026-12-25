import { expect } from 'bun:test';
import type { LightCyclesRiderName } from '@product/light-cycles-harness/light-cycles-board-view';
import {
  arenaShown,
  bannersShown,
  roundWinsShown,
} from '@product/light-cycles-harness/light-cycles-reads';
import {
  crashRiders,
  reachRoundCountdown,
  winRound,
} from '@product/light-cycles-harness/light-cycles-riding-actions';
import { arrangeRoundWins } from '@product/light-cycles-harness/light-cycles-round-actions';
import { onStartingCells } from '@product/light-cycles-harness/light-cycles-starting-cells';
import { Given, Step, Then, When } from '@product/test-world-harness/define';
import { settingUp } from '@product/test-world-harness/spec-world';

const RESULT_MS = 2000;

Given(
  'the {lightCyclesRound} round is counting down with {int} seconds left',
  async (w, round: number, seconds: number) => {
    await w.s.apply(reachRoundCountdown, round);
    expect((await w.s.read(arenaShown)).overlay).toStartWith(String(seconds));
  }
);
Then(
  '{lightCyclesRiders} are riding from their starting cells',
  async (w, riders: LightCyclesRiderName[]) => {
    expect(await w.s.read(onStartingCells, riders, 'set off')).toBe(true);
  }
);
Then(
  '{lightCyclesRiders} are (still )on their starting cells',
  async (w, riders: LightCyclesRiderName[]) => {
    expect(await w.s.read(onStartingCells, riders, 'waiting')).toBe(true);
  }
);

Step('no rider has a round win', async (w) => {
  if (settingUp(w)) await w.s.apply(arrangeRoundWins, {});
  const shown = Object.values(await w.s.read(roundWinsShown));
  expect(shown.every((wins) => wins === 0)).toBe(true);
});
Step(
  '{lightCyclesRider} (still )has {int} round win(s) and {lightCyclesRider} has {int}',
  async (
    w,
    ...[first, wins, second, other]: [
      LightCyclesRiderName,
      number,
      LightCyclesRiderName,
      number,
    ]
  ) => {
    const score = { [first]: wins, [second]: other };
    if (settingUp(w)) await w.s.apply(arrangeRoundWins, score);
    expect(await w.s.read(roundWinsShown)).toMatchObject(score);
  }
);

When('{lightCyclesRider} crashes', (w, rider: LightCyclesRiderName) =>
  w.s.apply(crashRiders, [rider])
);
When(
  '{lightCyclesRider} and {lightCyclesRider} both crash',
  (w, first: LightCyclesRiderName, second: LightCyclesRiderName) =>
    w.s.apply(crashRiders, [first, second], true)
);
Given(
  '{lightCyclesRider} won the {lightCyclesRound} round after Ember crashed',
  (w, winner: LightCyclesRiderName, round: number) =>
    w.s.apply(winRound, winner, round)
);

Then(
  'everyone sees {lightCyclesRider} won the round',
  async (w, rider: LightCyclesRiderName) => {
    const seen = await w.s.until(bannersShown, {
      maxMs: RESULT_MS,
      pred: (banners) =>
        banners.every((banner) =>
          banner.startsWith(`${rider} wins the round.`)
        ),
    });
    for (const banner of seen)
      expect(banner).toStartWith(`${rider} wins the round.`);
  }
);
Then('everyone sees the round is drawn', async (w) => {
  const seen = await w.s.until(bannersShown, {
    maxMs: RESULT_MS,
    pred: (banners) =>
      banners.every((banner) => banner.startsWith('The round is drawn.')),
  });
  for (const banner of seen) expect(banner).toStartWith('The round is drawn.');
});
Then(
  'the {lightCyclesRound} round is counting down on an arena with no trails',
  async (w, round: number) => {
    const board = await w.s.until((s) => arenaShown(s), {
      maxMs: RESULT_MS,
      pred: (shown) => shown.round === round && shown.phase === 'countdown',
    });
    expect(board.riders.every((rider) => rider.trail.length === 1)).toBe(true);
  }
);

When(
  'the result of the round won by {lightCyclesRider} has been shown for {int} seconds',
  async (w, rider: LightCyclesRiderName, seconds: number) => {
    const duration = seconds * 1000;
    const clock = () => w.s.read((s) => s.session.ports.clock.now());
    const deadline = (await clock()) + duration;
    const checks = Math.ceil(duration / 100);
    for (let index = 0; index < checks; index++) {
      const remaining = deadline - (await clock());
      if (remaining <= 100) break;
      const banners = await w.s.read(bannersShown);
      expect(banners.length).toBeGreaterThan(0);
      for (const banner of banners)
        expect(banner, String(remaining)).toStartWith(
          `${rider} wins the round.`
        );
      const left = deadline - (await clock());
      if (left > 100) await w.s.advanceTime(100);
    }
    const last = deadline - (await clock());
    if (last > 0) await w.s.advanceTime(last);
  }
);
