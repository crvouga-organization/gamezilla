import { expect, test } from 'bun:test';
import {
  spaceDeviceClientId,
  spacePresenceClientId,
} from '@libs/spaces-device-shared-ts/space-presence-client-id';

test('a host or guest out on the lobby screens maps to the same device client id', () => {
  for (const place of ['viewing', 'hosting-from-lobby', 'lobby'] as const)
    expect(spaceDeviceClientId(spacePresenceClientId('device-1', place))).toBe(
      'device-1'
    );
});
