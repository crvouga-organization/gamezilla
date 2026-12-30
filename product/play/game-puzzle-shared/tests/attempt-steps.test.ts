import { expect, test } from 'bun:test';
import {
  attemptCommands,
  type ChangeAttemptArgs,
  changeAttemptArgs,
  joinAttemptChanges,
  pausesBetweenSteps,
} from '@product/game-puzzle-shared/change-attempt-mutation';

const DAY_MS = 86_400_000;

function step(
  parentId: string,
  positionId: string,
  action = 'up'
): ChangeAttemptArgs {
  return {
    attemptId: 'attempt',
    parentId,
    positionId,
    command: { kind: 'play', action },
  };
}

function joinedSteps(count: number, action = 'up'): ChangeAttemptArgs | null {
  let joined: ChangeAttemptArgs | null = step('p0', 'p1', action);
  for (let index = 1; index < count && joined !== null; index += 1)
    joined = joinAttemptChanges(
      joined,
      step(`p${String(index)}`, `p${String(index + 1)}`, action),
      10
    );
  return joined;
}

test('a step takes the steps it continues along, with the pauses between them', () => {
  const two = joinAttemptChanges(
    step('start', 'one', 'left'),
    step('one', 'two', 'right'),
    400
  );
  const three = joinAttemptChanges(
    two ?? step('', ''),
    { ...step('two', 'three'), command: { kind: 'undo' } },
    -20
  );
  expect(three).toMatchObject({ parentId: 'start', positionId: 'three' });
  expect(attemptCommands(three ?? step('', ''))).toEqual([
    { kind: 'play', action: 'left' },
    { kind: 'play', action: 'right' },
    { kind: 'undo' },
  ]);
  expect(pausesBetweenSteps(three ?? step('', ''))).toEqual([400, -20]);
  expect(changeAttemptArgs.safeParse(three).success).toBeTrue();
});

test('a step alone stays the message every server knows', () => {
  expect(changeAttemptArgs.parse(step('start', 'one'))).toEqual(
    step('start', 'one')
  );
  expect(attemptCommands(step('start', 'one'))).toHaveLength(1);
  expect(pausesBetweenSteps(step('start', 'one'))).toEqual([]);
});

test('only the next step of the same attempt joins', () => {
  const waiting = step('start', 'one');
  const refused: readonly ChangeAttemptArgs[] = [
    step('start', 'two'),
    step('elsewhere', 'two'),
    step('one', 'start'),
    { ...step('one', 'two'), attemptId: 'another' },
    {
      ...step('one', 'two'),
      earlier: [{ command: { kind: 'undo' }, pauseAfterMs: 1 }],
    },
  ];
  for (const next of refused)
    expect(joinAttemptChanges(waiting, next, 1)).toBeNull();
});

test('a pause of more than a day, forwards or backwards, starts a new change', () => {
  const join = (pauseMs: number) =>
    joinAttemptChanges(step('start', 'one'), step('one', 'two'), pauseMs);
  for (const pauseMs of [DAY_MS, -DAY_MS]) expect(join(pauseMs)).not.toBeNull();
  for (const pauseMs of [DAY_MS + 1, -DAY_MS - 1])
    expect(join(pauseMs)).toBeNull();
});

test('what grows together stays small enough for one upload', () => {
  expect(joinedSteps(501)).toBeNull();
  const longest = joinedSteps(150);
  expect(attemptCommands(longest ?? step('', ''))).toHaveLength(150);
  expect(joinedSteps(20, 'x'.repeat(700))).toBeNull();
});
