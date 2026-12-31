import { expect, test } from 'bun:test';
import { followableId } from '@product/app-module-shared/followable-id';

const accepts = (id: string): boolean => followableId.safeParse(id).success;

test('an id made by a device, by the server or for a former person can be followed', () => {
  expect(accepts('0258c7f4-c0e7-4ee0-b798-fb82049f88f0')).toBe(true);
  expect(accepts(`deleted:${'a'.repeat(64)}`)).toBe(true);
  expect(accepts('space_1')).toBe(true);
});

test('an id that no device could ever follow is refused', () => {
  for (const id of ['', "o'brien", 'a/b', 'ä', 'a b', 'x'.repeat(124)])
    expect(accepts(id)).toBe(false);
});
