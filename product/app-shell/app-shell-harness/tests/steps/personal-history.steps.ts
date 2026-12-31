import { expect } from 'bun:test';
import {
  createPersonalIndex,
  findGames,
  type PersonalHistory,
} from '@product/game-session-client/personal-history';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const views = new WeakMap<HarnessWorld, PersonalHistory>();
function historyOf(w: HarnessWorld) {
  const view = views.get(w);
  if (!view) throw new Error('Expected personal history');
  return view;
}
const names = new Map([
  ['b', 'Bob'],
  ['external:carol', 'Carol'],
]);
Given(
  "Alice's history has a win over Bob in Connect Four, a loss on time to Bob in Chess and an imported Chess win over Carol",
  (w) => {
    const win = {
      id: 'first',
      game: 'Connect Four',
      at: 1,
      people: ['b'],
      result: 'won' as const,
      imported: false,
      timedOut: false,
    };
    views.set(
      w,
      createPersonalIndex().replace([
        win,
        {
          ...win,
          id: 'second',
          game: 'Chess',
          result: 'lost',
          timedOut: true,
          at: 2,
        },
        {
          ...win,
          id: 'third',
          game: 'Chess',
          people: ['external:carol'],
          imported: true,
          clock: '3+2',
          opening: 'Italian Game',
          at: 3,
        },
      ])
    );
  }
);
When('Alice compares her games with Bob', (w) => {
  const view = historyOf(w);
  w.memo.set('withBob', view.together.get('b'));
});
Then(
  'their two games show a win in one game and a loss on time in the other',
  (w) => {
    const groups = w.memo.get('withBob');
    if (!(groups instanceof Map)) throw new Error('expected games with Bob');
    expect(groups.size).toBe(2);
    expect(groups.get('Connect Four')).toMatchObject({
      played: 1,
      won: 1,
    });
    expect(groups.get('Chess')).toMatchObject({
      played: 1,
      lost: 1,
      flags: 1,
    });
  }
);
When('Alice searches her games for {string}', (w, query: string) => {
  const view = historyOf(w);
  w.memo.set(
    'matches',
    findGames(view, query, names).map((row) => row.id)
  );
});
Then("only Alice's victory over Bob is found", (w) => {
  expect(w.memo.get('matches')).toEqual(['first']);
});
Then("none of Alice's games is found", (w) => {
  expect(w.memo.get('matches')).toEqual([]);
});

Then('only the imported Chess win is found', (w) => {
  expect(w.memo.get('matches')).toEqual(['third']);
});
