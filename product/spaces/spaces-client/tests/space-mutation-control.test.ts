import { expect, test } from 'bun:test';
import {
  initialSpaceDeviceToken,
  SpaceDeviceControlAttr,
} from '@product/spaces-device-shared/space-device-state';
import { mutationControl } from '../src/use-space-mutation-control';

test('matchmaking sends the first device proof only after room confirmation for this member', () => {
  const phone = { clientId: 'phone', token: initialSpaceDeviceToken('phone') };
  const local = SpaceDeviceControlAttr.controls({ alice: phone });
  expect(mutationControl(local, 'alice', 'phone')).toBeUndefined();
  expect(
    mutationControl(
      {
        ...local,
        ...SpaceDeviceControlAttr.initialized(['bob']),
      },
      'alice',
      'phone'
    )
  ).toBeUndefined();
  const confirmed = {
    ...local,
    ...SpaceDeviceControlAttr.initialized(['alice']),
  };
  expect(mutationControl(confirmed, 'alice', 'phone')).toEqual(phone);
  expect(() => mutationControl(confirmed, 'alice', 'tablet')).toThrow(
    'Use this device'
  );
});

test('a handoff sends the replacement token and fences the previous device', () => {
  const tablet = { clientId: 'tablet', token: 'transfer' };
  const state = {
    ...SpaceDeviceControlAttr.initialized(['alice']),
    ...SpaceDeviceControlAttr.controls({ alice: tablet }),
  };
  expect(mutationControl(state, 'alice', 'tablet')).toEqual(tablet);
  expect(() => mutationControl(state, 'alice', 'phone')).toThrow(
    'Use this device'
  );
});

test('revoking control does not restore initial device privileges', () => {
  const state = {
    ...SpaceDeviceControlAttr.initialized(['alice']),
    ...SpaceDeviceControlAttr.controls({}),
  };
  expect(() => mutationControl(state, 'alice', 'phone')).toThrow(
    'Use this device'
  );
});
