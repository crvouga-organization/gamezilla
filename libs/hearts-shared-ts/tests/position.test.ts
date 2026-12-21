import { expect, test } from 'bun:test';
import {
  decodeHearts,
  encodeHearts,
  INITIAL_HEARTS,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';

test('replay rejects negative, fractional, nonfinite and out-of-history offsets', () => {
  const actions = ['pass:black', '2C'];
  for (const ply of [-1, 0.1, 3, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => heartsRules.replay(actions, ply)).toThrow(
      'Invalid Hearts replay position'
    );
  }
  expect(() => heartsRules.replay([], 1)).toThrow(
    'Invalid Hearts replay position'
  );
});

test('replay retains the variant at zero and ignores a corrupt suffix beyond the selected prefix', () => {
  const actions = ['pass:black:spot', '2C', '2C'];
  expect(heartsRules.replay(actions, 0)).toBe(
    'hearts:1:pass:0,0,0,0:-::-:spot'
  );
  expect(heartsRules.replay(actions, 2)).toBe(
    'hearts:1:play:0,0,0,0:1:2C:-:spot'
  );
  expect(() => heartsRules.replay(actions, 3)).toThrow('not a move here');
});

// regression: hearts-unreachable-position
test('a position play cannot reach is not a Hearts position', () => {
  for (const unreachable of [
    'hearts:4:pass:10,20,30,40:-::0,0,26,0',
    'hearts:8:pass:10,20,30,40:-::0,0,26,0',
    'hearts:1:done:0,0,0,0:-::-',
    'hearts:2:pass:150,0,0,0:-::26,0,0,0',
    'hearts:6:play:100,0,0,0:0::26,0,0,0',
  ]) {
    expect(decodeHearts(unreachable)).toBeNull();
    expect(heartsRules.recognizes(unreachable)).toBe(false);
  }
});

test('positions play reaches still read back as written', () => {
  for (const reachable of [
    encodeHearts(INITIAL_HEARTS),
    'hearts:4:play:10,20,30,40:2::0,0,26,0',
    'hearts:5:pass:10,20,30,40:-::0,0,26,0',
    'hearts:9:done:100,20,30,40:-::26,0,0,0',
  ]) {
    const position = decodeHearts(reachable);
    expect(position).not.toBeNull();
    expect(encodeHearts(present(position, 'position'))).toBe(reachable);
  }
});
