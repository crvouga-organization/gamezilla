import { expect, test } from 'bun:test';
import {
  choices,
  DINOSAUR_PRESETS,
  featureKeys,
  NEUTRAL_DINOSAUR,
  partKeys,
} from '@platform/dinosaur-pet-client/catalog';
import {
  dinosaurLook,
  dinosaurOptions,
  FIRST_PET,
} from '@product/permissions-shared/dinosaur';

test('saved avatars accept every studio choice and share the same neutral default', () => {
  expect(FIRST_PET.look).toEqual(NEUTRAL_DINOSAUR);
  expect(dinosaurOptions.keyof().options).toEqual([...partKeys]);
  for (const key of partKeys) {
    expect([...dinosaurOptions.shape[key].options]).toEqual([...choices[key]]);
  }
  expect(dinosaurLook.shape.features.unwrap().keyof().options).toEqual([
    ...featureKeys,
  ]);
  for (const look of DINOSAUR_PRESETS)
    expect(dinosaurLook.parse(look)).toEqual(look);
});
