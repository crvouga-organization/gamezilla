import { expect, test } from 'bun:test';
import type { Play } from '../src/play-each';
import { playEach, replayLanes } from '../src/play-each';

const plays: Play<number>[] = Array.from({ length: 9 }, (_, index) => ({
  key: String(index),
  subject: index,
  replay: null,
  fidelity: 'in-process',
}));

test('in-process replays stripe across at most four players and return in request order', async () => {
  expect(replayLanes(plays).map((lane) => lane.map((p) => p.subject))).toEqual([
    [0, 4, 8],
    [1, 5],
    [2, 6],
    [3, 7],
  ]);
  const results = await playEach(plays);
  expect(
    results.map(({ subject, replayed }) => [subject, replayed.key])
  ).toEqual(plays.map(({ subject, key }) => [subject, key]));
  expect(await playEach([])).toEqual([]);
});

test.each(['localhost', null] as const)(
  'keeps %s and mixed recordings serial',
  (fidelity) => {
    const mixed = plays.map((play, index) =>
      index === 1 ? { ...play, fidelity } : play
    );
    expect(replayLanes(mixed)).toEqual([mixed]);
  }
);
