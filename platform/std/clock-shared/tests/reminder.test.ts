import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createReminder } from '@platform/clock-shared/reminder';

function reminded() {
  const { clock, timers } = createHarnessClock();
  let times = 0;
  const reminder = createReminder(timers, () => {
    times += 1;
  });
  return { clock, reminder, times: () => times };
}

test('a reminder comes once, at the time it was first set for', () => {
  const { clock, reminder, times } = reminded();
  reminder.setIn(100);
  clock.advance(60);
  reminder.setIn(100);
  clock.advance(39);
  expect([times(), reminder.isSet()]).toEqual([0, true]);
  clock.advance(1);
  expect([times(), reminder.isSet()]).toEqual([1, false]);
  clock.advance(1_000);
  expect(times()).toBe(1);
});

test('a cleared reminder never comes, and the next one starts afresh', () => {
  const { clock, reminder, times } = reminded();
  reminder.setIn(100);
  clock.advance(99);
  reminder.clear();
  expect(reminder.isSet()).toBe(false);
  reminder.setIn(100);
  clock.advance(99);
  expect(times()).toBe(0);
  clock.advance(1);
  expect(times()).toBe(1);
});

test('a reminder can be set again while it is coming', () => {
  const { clock, timers } = createHarnessClock();
  const came: number[] = [];
  const reminder = createReminder(timers, () => {
    came.push(clock.now());
    if (came.length < 3) reminder.setIn(10);
  });
  const start = clock.now();
  reminder.setIn(10);
  for (let step = 0; step < 10; step += 1) clock.advance(10);
  expect(came.map((at) => at - start)).toEqual([10, 20, 30]);
});
