import { expect, test } from 'bun:test';
import {
  bindQuintModel,
  findQuintBinding,
  quintBinding,
} from '@platform/quint-shared/registry';

test('duplicate model registration preserves the original replay binding', () => {
  const model = 'registry-test';
  const original = {
    model,
    actions: {},
    observe: async () => ({ ready: true }),
  };
  expect(findQuintBinding(model)).toBeUndefined();
  expect(() => quintBinding(model)).toThrow('has no binding');
  bindQuintModel(original);
  expect(quintBinding(model)).toBe(original);
  expect(() => bindQuintModel({ ...original, traces: 2 })).toThrow(
    'is bound twice'
  );
  expect(quintBinding(model)).toBe(original);
});
