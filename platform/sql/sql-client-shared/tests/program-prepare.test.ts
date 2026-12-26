import { expect, test } from 'bun:test';
import {
  preparedProgramEntry,
  prepareSqliteProgram,
  transactionProgramPreparers,
} from '../src/statements';

test('prepareSqliteProgram ignores unregistered clients and deduplicates in-flight and settled work', async () => {
  const unregistered = {};
  expect(
    prepareSqliteProgram(unregistered, 'program.js', {
      kind: 'prepare',
      target: 'base',
    })
  ).toBeUndefined();
  expect(
    preparedProgramEntry(unregistered, 'program.js', {
      kind: 'prepare',
      target: 'base',
    })
  ).toBeUndefined();

  const db = {};
  const gate = Promise.withResolvers<void>();
  const calls: string[] = [];
  transactionProgramPreparers.set(db, async ({ module, input }) => {
    calls.push(`${module}:${JSON.stringify(input)}`);
    await gate.promise;
  });

  const baseInput = { kind: 'prepare', target: 'base' } as const;
  const first = prepareSqliteProgram(db, 'program.js', baseInput);
  const second = prepareSqliteProgram(db, 'program.js', baseInput);
  expect(first).toBeDefined();
  expect(second).toBe(first);
  expect(preparedProgramEntry(db, 'program.js', baseInput)).toBe(first);

  gate.resolve();
  await first;
  expect(preparedProgramEntry(db, 'program.js', baseInput)).toBe(true);
  expect(prepareSqliteProgram(db, 'program.js', baseInput)).toBeUndefined();
  expect(calls).toHaveLength(1);
});

test('prepareSqliteProgram separates replay game states and evicts failed attempts so retries succeed', async () => {
  const db = {};
  let shouldFail = true;
  const calls: unknown[] = [];
  transactionProgramPreparers.set(db, async ({ input }) => {
    calls.push(input);
    if (shouldFail) {
      shouldFail = false;
      throw new Error('transient module load failure');
    }
  });

  const replayFalse = {
    kind: 'prepare',
    target: 'replay',
    gamesLoaded: false,
  } as const;
  const replayTrue = {
    kind: 'prepare',
    target: 'replay',
    gamesLoaded: true,
  } as const;
  const heldTopics = { kind: 'prepare', target: 'held-topics' } as const;

  await prepareSqliteProgram(db, 'program.js', replayFalse);
  expect(preparedProgramEntry(db, 'program.js', replayFalse)).toBeUndefined();

  await prepareSqliteProgram(db, 'program.js', replayFalse);
  expect(preparedProgramEntry(db, 'program.js', replayFalse)).toBe(true);

  await prepareSqliteProgram(db, 'program.js', replayTrue);
  expect(preparedProgramEntry(db, 'program.js', replayTrue)).toBe(true);

  await prepareSqliteProgram(db, 'program.js', heldTopics);
  expect(preparedProgramEntry(db, 'program.js', heldTopics)).toBe(true);
  expect(calls).toHaveLength(4);
});
