import { expect, test } from 'bun:test';
import { changedAt } from '@pkgs/billing-root-shared-ts/changed-at';

test('an unknown provider timestamp cannot mask the latest settlement or fabricate a change', () => {
  expect(changedAt([])).toEqual({});
  expect(changedAt([null, NaN, Infinity, -Infinity])).toEqual({});
  expect(changedAt([null, 0, NaN])).toEqual({ changedAtMs: 0 });
  const changes = [null, 10, NaN, 80, Infinity, 15, 80];
  expect(changedAt(changes)).toEqual({ changedAtMs: 80 });
  expect(changedAt(changes.reverse())).toEqual({ changedAtMs: 80 });
});
