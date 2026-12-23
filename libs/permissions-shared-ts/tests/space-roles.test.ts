import { expect, test } from 'bun:test';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  leftWhileConnecting,
  spaceRoomAdmits,
} from '@libs/permissions-shared-ts/space-roles';

const MEMBER = [PERMISSION.spacesParticipate];
const VISITOR = [PERMISSION.spacesJoin];

test('members and people who may join are admitted to a space', () => {
  expect(spaceRoomAdmits(MEMBER)).toBe(true);
  expect(spaceRoomAdmits(VISITOR)).toBe(true);
  expect(spaceRoomAdmits([])).toBe(false);
});

test('a member who lost their place while connecting has left', async () => {
  expect(await leftWhileConnecting(MEMBER, () => Promise.resolve([]))).toBe(
    true
  );
  expect(
    await leftWhileConnecting(MEMBER, () => Promise.resolve(VISITOR))
  ).toBe(true);
});

test('a member who kept their place, or whose rights cannot be read, stays', async () => {
  expect(await leftWhileConnecting(MEMBER, () => Promise.resolve(MEMBER))).toBe(
    false
  );
  expect(await leftWhileConnecting(MEMBER, () => Promise.resolve(null))).toBe(
    false
  );
});

test('the rights of somebody who only visits are not read again', async () => {
  let reads = 0;
  const left = await leftWhileConnecting(VISITOR, () => {
    reads += 1;
    return Promise.resolve([]);
  });
  expect({ left, reads }).toEqual({ left: false, reads: 0 });
});
