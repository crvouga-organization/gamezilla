import { expect, test } from 'bun:test';
import type { Detail, Register, Schema } from '../src/register';
import { attributePlan, retrieval } from '../src/register-policy';

test('a register requires an identity, one accessible name per operation and no visual options', () => {
  type Input = Parameters<typeof Register<string>>[0];
  type WithoutName = Omit<Input, 'inspectLabel'> & {
    inspect: (value: string) => void;
  };
  const constraints: [
    WithoutName extends Input ? false : true,
    readonly [Detail<string>] extends Schema<string> ? false : true,
    readonly [] extends Schema<string> ? false : true,
    Extract<
      keyof Detail<string>,
      'width' | 'align' | 'primary' | 'color' | 'icon'
    > extends never
      ? true
      : false,
  ] = [true, true, true, true];
  expect(constraints.every(Boolean)).toBe(true);
});
test('a register always draws its records in brief on a phone', () => {
  type Input = Parameters<typeof Register<string>>[0];
  type WithoutBrief = Omit<Input, 'brief'>;
  const briefRequired: WithoutBrief extends Input ? false : true = true;
  expect(briefRequired).toBe(true);
});
test('retrying retains recovery, pending state and a stable name', () => {
  const problem = { title: 'Failed', body: 'Try again', onRetry: () => {} };
  for (const pending of [true, false]) {
    for (const failure of [problem, undefined]) {
      const read = retrieval({ pending, label: 'Reading', failure });
      expect('label' in read).toBe(pending);
      expect('failure' in read ? read.failure : undefined).toBe(failure);
    }
  }
  expect(attributePlan('identity')).toEqual({ primary: true });
  for (const meaning of [
    'quantity',
    'status',
    'reference',
    'time-of-day',
    'moment',
    'description',
  ] as const) {
    expect('primary' in attributePlan(meaning)).toBe(false);
  }
});
