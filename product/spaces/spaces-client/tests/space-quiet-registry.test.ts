import { expect, test } from 'bun:test';
import {
  markSpaceQuiet,
  noteSpaceQuiet,
  registerSpaceQuiet,
  spaceClientIsQuiet,
} from '@product/spaces-client/space-quiet-registry';

test('disposing a device removes its quiet mark and wake callback together', () => {
  const id = 'leaving';
  const called: boolean[] = [];
  const leave = registerSpaceQuiet(id, (quiet) => called.push(quiet));
  noteSpaceQuiet(id, true);
  expect(spaceClientIsQuiet(id)).toBe(true);
  leave();
  markSpaceQuiet(id, false);
  expect(called).toEqual([]);
  expect(spaceClientIsQuiet(id)).toBe(false);
});

test('a replacement starts active and an old disposer cannot remove its registration', () => {
  const id = 'returning';
  const leave = registerSpaceQuiet(id, () => {});
  noteSpaceQuiet(id, true);
  const called: boolean[] = [];
  const finish = registerSpaceQuiet(id, (quiet) => called.push(quiet));
  try {
    leave();
    expect(spaceClientIsQuiet(id)).toBe(false);
    markSpaceQuiet(id, false);
    expect(called).toEqual([false]);
  } finally {
    finish();
  }
});

test('a late timer cannot store quiet state for an absent device', () => {
  noteSpaceQuiet('gone', true);
  expect(spaceClientIsQuiet('gone')).toBe(false);
});
