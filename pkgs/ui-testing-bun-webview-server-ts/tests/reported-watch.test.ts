import { expect, test } from 'bun:test';
import { throwLayoutProblems } from '../src/chrome-layout-watch';
import { reportedWatch } from '../src/reported-watch';

const SHIFTED = {
  problems: () => ['  the board moved by 77 px'],
  settle: async () => {},
};

test('a page that shifts ends a test, unless its problems are only reported', async () => {
  const reported: string[] = [];
  const watch = reportedWatch(SHIFTED, (problem) => reported.push(problem));
  expect(() => throwLayoutProblems(SHIFTED)).toThrow('the board moved');
  expect(() => throwLayoutProblems(watch)).not.toThrow();
  expect(reported).toEqual([]);
  await watch.settle();
  expect(reported).toEqual(SHIFTED.problems());
});
