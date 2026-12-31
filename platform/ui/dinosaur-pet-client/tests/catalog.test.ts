import { expect, test } from 'bun:test';
import {
  choices,
  DINOSAUR_PRESETS,
  dinosaurPreset,
  NEUTRAL_DINOSAUR,
  nextPreset,
  partKeys,
  sameDinosaurLook,
  shuffleLook,
} from '../src/catalog';

test('presets wrap and centered adjustments compare like missing ones', () => {
  const first = nextPreset(NEUTRAL_DINOSAUR);
  expect(DINOSAUR_PRESETS[0]).toEqual(first);
  const centered = { ...first, features: { eyeGap: 0 } };
  expect(sameDinosaurLook(centered, first)).toBe(true);
  expect(DINOSAUR_PRESETS[1]).toEqual(nextPreset(centered));
  const last = DINOSAUR_PRESETS.at(-1);
  if (!last) throw new Error('Expected a preset');
  expect(nextPreset(last)).toEqual(first);
  expect(sameDinosaurLook({ ...first, features: { eyeGap: 1 } }, first)).toBe(
    false
  );
});

test('shuffling accepts an injected source and rejects out-of-range values', () => {
  const low = shuffleLook(() => 0);
  const high = shuffleLook(() => 0.99999);
  expect(Object.keys(choices)).toEqual([...partKeys]);
  for (const key of partKeys) {
    expect(low[key]).toBe(choices[key][0]);
    expect(choices[key].at(-1)).toBe(high[key]);
  }
  expect(() => shuffleLook(() => 1)).toThrow(RangeError);
  expect(() => shuffleLook(() => -1)).toThrow(RangeError);
});

test('each style has an independent starter look', () => {
  for (const style of choices.style) {
    const starter = dinosaurPreset(style);
    expect(starter.style).toBe(style);
    expect(starter).not.toBe(dinosaurPreset(style));
    expect(DINOSAUR_PRESETS).toContainEqual(starter);
  }
});
