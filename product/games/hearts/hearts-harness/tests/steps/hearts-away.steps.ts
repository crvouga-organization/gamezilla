import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  letStandInPass,
  letStandInPlay,
  stayOffline,
  takeBackHeartsSide,
} from '@product/hearts-harness/hearts-stand-ins';
import { STAND_IN_FIRST_TWO_TRICKS } from '@product/hearts-harness/hearts-tables';
import { TRICK_TABLE } from '@product/hearts-harness/hearts-trick-tables';
import { Given, Then, When } from '@product/test-world-harness/define';
import {
  held,
  plan,
  planned,
  remembered,
  seated,
  sees,
  seesOnce,
  setUpTable,
  sideNamed,
} from './hearts-world';

const SECOND_MS = 1000;

Given(
  "{actor}'s phone has been offline for {int} seconds",
  async (w, actor: string, seconds: number) => {
    await setUpTable(w);
    await w.s.apply(stayOffline, actor, seconds * SECOND_MS);
  }
);
Given('a stand-in is playing {heartsSeat} for Bob', (w, side: GameSide) =>
  plan(w, { away: side })
);
Given(
  "a stand-in is playing {heartsSeat} for Bob and it is West's turn",
  (w, side: GameSide) =>
    plan(w, {
      away: side,
      table: planned(w).table ?? TRICK_TABLE,
      stage: 'south led',
    })
);
Given(
  "a stand-in has played {heartsSeat}'s cards for Bob in the first two tricks",
  (w, side: GameSide) =>
    plan(w, {
      away: side,
      table: TRICK_TABLE,
      stage: 'passed',
      then: STAND_IN_FIRST_TWO_TRICKS,
    })
);
Given('Bob is back online', (w) => plan(w, { back: true }));

When("Bob's stand-in passes for {heartsSeat}", async (w, side: GameSide) => {
  await setUpTable(w);
  await w.s.apply(letStandInPass, seated(w).white, side);
});
When("Bob's stand-in plays for {heartsSeat}", async (w, side: GameSide) => {
  await setUpTable(w);
  await w.s.apply(letStandInPlay, seated(w).white, side);
});
When('{actor} takes back his/her side', async (w, actor: string) => {
  await setUpTable(w);
  await w.s.apply(takeBackHeartsSide, actor);
});

Then(
  "three cards from {heartsSeat}'s hand are passed to {heartsSeat}",
  async (w, giver: GameSide, receiver: GameSide) => {
    const person = seated(w)[receiver];
    const before = held(remembered(w, person));
    const view = await seesOnce(w, person, (v) =>
      held(v).some((card) => !before.includes(card))
    );
    const received = held(view).filter((card) => !before.includes(card));
    expect(received).toHaveLength(3);
    const givers = held(remembered(w, seated(w)[giver]));
    for (const card of received) expect(givers).toContain(card);
  }
);
Then(
  '{actor}, {actor} and {actor} see a stand-in playing {heartsSeat} for {actor}',
  async (w, ...named: string[]) => {
    const side = sideNamed(named[3]);
    const person = present(named[4], 'named[4]');
    const id = (await sees(w, person)).screen.me;
    for (const actor of named.slice(0, 3)) {
      const view = await seesOnce(w, actor, (v) => v.standIns.includes(side));
      expect(view.standIns).toContain(side);
      expect(view.screen.current?.[side].person).toBe(id);
    }
  }
);
