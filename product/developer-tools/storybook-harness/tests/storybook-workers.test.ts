import { expect, test } from 'bun:test';
import { storybookWorkers } from '../storybook/workers';

// regression: storybook-browsers-outran-the-runner
test('the suite runs two browsers at most, whatever the run allows', () => {
  expect([undefined, '', '1', '2', '8'].map(storybookWorkers)).toEqual([
    2, 2, 1, 2, 2,
  ]);
});

test.each(['0', '1.5', 'many'])(
  'a malformed concurrency %j fails before the suite starts',
  (value) => {
    expect(() => storybookWorkers(value)).toThrow('VERIFY_TEST_CONCURRENCY');
  }
);
