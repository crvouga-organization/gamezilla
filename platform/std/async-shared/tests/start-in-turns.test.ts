import { expect, test } from 'bun:test';
import { createFileArrivals } from '@platform/async-shared/arriving-files';
import { startInTurns } from '@platform/async-shared/start-in-turns';

const START_MS = 2;

function slowStarts() {
  let now = 0;
  const turns: (() => void)[] = [];
  const started: string[] = [];
  const ports = {
    monotonicNow: () => now,
    timers: {
      setTimeout: (run: () => void) => turns.push(run),
      clearTimeout: () => undefined,
    },
  };
  const start = (name: string): void => {
    now += START_MS;
    started.push(name);
  };
  const nextTurn = (): void => {
    for (const turn of turns.splice(0)) turn();
  };
  return { ports, start, started, nextTurn };
}

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

test('work starts at once until the task has done enough, then in order in later tasks', () => {
  const { ports, start, started, nextTurn } = slowStarts();
  const inTurn = startInTurns(ports);
  for (const name of NAMES) inTurn(() => start(name));
  expect(started).toEqual(['a', 'b', 'c']);
  nextTurn();
  expect(started).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  inTurn(() => start('later'));
  nextTurn();
  expect(started).toEqual([...NAMES, 'later']);
  nextTurn();
  inTurn(() => start('fresh'));
  expect(started.at(-1)).toBe('fresh');
});

test('work that fails to start does not hold back the rest', () => {
  const { ports, start, started, nextTurn } = slowStarts();
  const inTurn = startInTurns(ports);
  for (const name of ['a', 'b', 'c']) inTurn(() => start(name));
  inTurn(() => {
    throw new Error('refused');
  });
  inTurn(() => start('d'));
  expect(nextTurn).toThrow('refused');
  nextTurn();
  expect(started).toEqual(['a', 'b', 'c', 'd']);
});

// regression: opening a space asked for every game file in one task and froze it
test('many files are not all asked for in one task', async () => {
  const { ports, start, started, nextTurn } = slowStarts();
  const arrives = createFileArrivals({
    timers: ports.timers,
    monotonicNow: ports.monotonicNow,
    isHere: () => false,
    prepare: () => undefined,
    request: async (url) => {
      start(url);
      return new Response('');
    },
  });
  const all = Promise.all(NAMES.map(arrives));
  expect(started).toEqual(['a', 'b', 'c']);
  nextTurn();
  nextTurn();
  await all;
  expect(started).toEqual(NAMES);
});
