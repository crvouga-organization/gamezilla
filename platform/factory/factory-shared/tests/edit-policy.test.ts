import { expect, test } from 'bun:test';
import {
  MAX_CHANGES,
  MAX_CONTENT,
  restrictedEdit,
  validate,
} from '../src/edit-policy';
import { retry } from '../src/retry';
import { Unavailable } from '../src/unavailable';

test('only bounded text proposals pass publication policy', () => {
  const change = { path: 'product/src/a.ts', content: 'new value' };
  const allowed = (path: string) => path === change.path;
  validate([change], allowed);
  for (const edits of [
    [],
    [{ ...change, path: 'other' }],
    [{ ...change, content: '\0' }],
    [{ ...change, content: 'x'.repeat(MAX_CONTENT + 1) }],
    Array.from({ length: MAX_CHANGES + 1 }, () => change),
  ])
    expect(() => validate(edits, allowed)).toThrow();
});

test('inference outages back off and do not turn into a false success', async () => {
  const delays: number[] = [];
  const fail = async () => {
    throw new Unavailable('offline');
  };
  await expect(
    retry(
      fail,
      async (t) => {
        delays.push(t);
      },
      [1, 2]
    )
  ).rejects.toThrow('offline');
  expect(delays).toEqual([1, 2]);
});

test('routine changes preserve tests, assertions and diagnostics', () => {
  const change = (content: string, path = 'src/app.ts') => ({ path, content });
  expect(
    restrictedEdit(
      change('test("ok", pass);', 'src/a.test.ts'),
      'test("failure", fail);'
    )
  ).toBeTrue();
  expect(
    restrictedEdit(change('assert.ok(true);'), 'assert.ok(actual);')
  ).toBeTrue();
  expect(
    restrictedEdit(change(['// @ts', 'ignore\nx();'].join('-')), 'x();')
  ).toBeTrue();
  expect(
    restrictedEdit(change('test.skip("x", fn);', 'tests/x.ts'), '')
  ).toBeTrue();
  expect(
    restrictedEdit(
      change('test("a", fn);\ntest("b", fn);', 'tests/x.ts'),
      'test("a", fn);'
    )
  ).toBeFalse();
  expect(
    restrictedEdit(
      change('fixed();\nassert.ok(valid);'),
      'broken();\nassert.ok(valid);'
    )
  ).toBeFalse();
});
