import { expect, test } from 'bun:test';
import { finishedTurnTimes } from '@libs/game-session-client-ts/use-game-records';

const THREE_MOVES = '2,black,1500,58500;3,white,2000,58000;';

// regression: rematch-offer-hides-thinking-times
test('a rematch offer after the game keeps the thinking times in the history', () => {
  const finished = finishedTurnTimes(
    { revision: 3, turn_times: THREE_MOVES },
    3
  );
  expect(finished?.map((time) => time?.spentMs ?? null)).toEqual([
    null,
    1500,
    2000,
  ]);
  for (const answers of [1, 2, 3])
    expect(
      finishedTurnTimes({ revision: 3 + answers, turn_times: THREE_MOVES }, 3)
    ).toEqual(finished);
});

test('times are hidden when the history lists more moves than were played', () => {
  expect(
    finishedTurnTimes({ revision: 3, turn_times: THREE_MOVES }, 4)
  ).toBeUndefined();
});
