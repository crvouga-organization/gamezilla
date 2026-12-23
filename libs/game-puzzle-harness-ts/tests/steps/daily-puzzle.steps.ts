import { expect } from 'bun:test';
import {
  afterMidnight,
  finishDailyPuzzle,
  nextUtcDay,
  offerDailyPuzzles,
  solveDailyPuzzle,
  solveDailyPuzzleAgain,
  startDailyPuzzle,
} from '@libs/game-puzzle-harness-ts/daily-puzzle-actions';
import {
  dailyPuzzleSeen,
  dailyScoreSeen,
  dailyStreakSeen,
} from '@libs/game-puzzle-harness-ts/daily-puzzle-observations';
import { reopenContentDevice } from '@libs/game-puzzle-harness-ts/offline-actions';
import { Given, Then, When } from './world';

const PHONE = 'bob:phone';

Given('a game offers daily puzzles', async (w) => {
  await w.run.apply(offerDailyPuzzles);
});

Given("Bob has solved today's daily puzzle", async (w) => {
  await w.run.apply(offerDailyPuzzles);
  await w.run.apply(solveDailyPuzzle, PHONE);
});

Given("Bob has solved today's daily puzzle on his phone", async (w) => {
  await w.run.apply(offerDailyPuzzles);
  await w.run.apply(solveDailyPuzzle, PHONE);
});

Given("Bob has solved today's daily puzzle using a hint", async (w) => {
  await w.run.apply(offerDailyPuzzles);
  await w.run.apply(solveDailyPuzzle, PHONE, { hint: true });
});

Given(
  'Bob has solved the daily puzzle {int} days in a row',
  async (w, days: number) => {
    await w.run.apply(offerDailyPuzzles);
    for (let day = 0; day < days; day += 1) {
      if (day > 0) await w.run.apply(nextUtcDay, 1);
      await w.run.apply(solveDailyPuzzle, PHONE);
    }
  }
);

Given("Bob has not solved yesterday's daily puzzle", async (w) => {
  await w.run.apply(offerDailyPuzzles);
  await w.run.apply(nextUtcDay, 1);
});

Given('Bob has missed a day', async (w) => {
  await w.run.apply(nextUtcDay, 2);
});

Given("Bob has started today's daily puzzle", async (w) => {
  await w.run.apply(offerDailyPuzzles);
  await w.run.apply(startDailyPuzzle, PHONE);
});

When("Alice and Bob open today's daily puzzle", async (w) => {
  await w.run.apply(startDailyPuzzle, 'alice:phone');
  await w.run.apply(startDailyPuzzle, PHONE);
});

When('the next UTC day begins', async (w) => {
  await w.run.apply(nextUtcDay, 1);
});

When("Bob solves today's daily puzzle", async (w) => {
  await w.run.apply(solveDailyPuzzle, PHONE);
});

When("Bob solves today's daily puzzle again", async (w) => {
  await w.run.apply(solveDailyPuzzleAgain, PHONE);
});

When("Bob solves the next day's daily puzzle", async (w) => {
  await w.run.apply(nextUtcDay, 1);
  await w.run.apply(solveDailyPuzzle, PHONE);
});

When("Bob solves the next day's daily puzzle of another game", async (w) => {
  await w.run.apply(nextUtcDay, 1);
  await w.run.apply(solveDailyPuzzle, PHONE, { game: 'other-counting' });
});

When("Bob solves yesterday's daily puzzle", async (w) => {
  await w.run.apply(solveDailyPuzzle, PHONE, { daysAgo: 1 });
});

When(
  'Bob solves it {int} minutes after midnight UTC',
  async (w, minutes: number) => {
    await w.run.apply(afterMidnight, minutes);
    await w.run.apply(finishDailyPuzzle, PHONE);
  }
);

When('Bob opens the app on his tablet', async (w) => {
  await w.run.apply(reopenContentDevice, 'bob:tablet');
});

Then('Alice and Bob have the same daily puzzle', async (w) => {
  expect(await w.run.read(dailyPuzzleSeen, 'alice:phone')).toBe(
    await w.run.read(dailyPuzzleSeen, PHONE)
  );
});

Then('Bob has a different daily puzzle to solve', async (w) => {
  expect(await w.run.read(dailyPuzzleSeen, PHONE)).not.toBe(
    await w.run.read(dailyPuzzleSeen, PHONE, 1)
  );
  expect(await w.run.read(dailyScoreSeen, PHONE)).toBeNull();
});

Then("Bob's result for the day is {int} stars", async (w, stars: number) => {
  expect(await w.run.read(dailyScoreSeen, PHONE)).toMatchObject({
    solved: true,
    stars,
  });
});

Then("Bob's result for yesterday is kept", async (w) => {
  expect(await w.run.read(dailyScoreSeen, PHONE, 1)).toMatchObject({
    solved: true,
    counts: false,
  });
});

Then('Bob has {int} day(s) in a row', async (w, days: number) => {
  expect(await w.run.read(dailyStreakSeen, PHONE)).toMatchObject({
    current: days,
  });
});

Then("Bob's best is {int} days in a row", async (w, days: number) => {
  expect(await w.run.read(dailyStreakSeen, PHONE)).toMatchObject({
    best: days,
  });
});

Then("Bob's tablet shows {int} day in a row", async (w, days: number) => {
  expect(await w.run.read(dailyStreakSeen, 'bob:tablet')).toMatchObject({
    current: days,
    today: true,
  });
});
