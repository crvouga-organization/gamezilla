import { expect, test } from 'bun:test';
import { failureRecordingOf } from '../storybook/recording';

// regression: nightly-visual-checks-recorded-for-nobody
test('a part of the night records nothing, every other run keeps its failures', () => {
  expect(['1/8', '8/8', undefined, ''].map(failureRecordingOf)).toEqual([
    'off',
    'off',
    'retain-on-failure',
    'retain-on-failure',
  ]);
});
