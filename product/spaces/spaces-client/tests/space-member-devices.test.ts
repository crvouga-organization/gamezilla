import { expect, test } from 'bun:test';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import { memberDevices } from '@product/spaces-client/space-member-devices';
import {
  sessionDeviceKind,
  spacePresenceClientId,
  spaceSessionId,
} from '@product/spaces-device-shared/space-presence-client-id';

const roster = [
  { id: 'host', clientId: 'phone' },
  { id: 'host', clientId: 'desktop' },
  { id: 'host', clientId: 'phone' },
  { id: 'host', clientId: 'lobby:desktop' },
  { id: 'host', clientId: 'away:tablet' },
  { id: 'guest', clientId: 'tablet' },
];

test('People counts unique viewing devices and finds this device regardless of roster order', () => {
  const lookup = memberDevices(
    roster,
    {
      host: { clientId: 'phone', token: 'private' },
      guest: { clientId: 'tablet', token: 'private' },
    },
    'host',
    'desktop'
  );
  expect(lookup('host')).toEqual({
    connected: [
      { here: true, inControl: false },
      { here: false, inControl: true },
    ],
    controllerAbsent: false,
  });
  expect(lookup('guest')).toEqual({
    connected: [{ here: false, inControl: true }],
    controllerAbsent: false,
  });
});

test('a disconnect does not promote a mirror and a handoff does not add a device', () => {
  const remaining = roster.filter((actor) => actor.clientId !== 'phone');
  const lookup = (clientId: string) =>
    memberDevices(
      remaining,
      { host: { clientId, token: 'private' } },
      'host',
      'desktop'
    )('host');
  expect(lookup('phone')).toEqual({
    connected: [{ here: true, inControl: false }],
    controllerAbsent: true,
  });
  expect(lookup('desktop')).toEqual({
    connected: [{ here: true, inControl: true }],
    controllerAbsent: false,
  });
});

test('only a known category travels with a new room session', () => {
  for (const [agent, kind] of [
    ['iPhone Version/17 Safari/604', 'iphone'],
    ['iPad Safari/604', 'ipad'],
    ['Android 14 Chrome/140', 'android'],
    ['Chrome/140 Safari/537 Edg/140', 'edge'],
    ['Chrome/140 Safari/537', 'chrome'],
    ['Version/18 Safari/605', 'safari'],
    ['Firefox/138', 'firefox'],
  ] as const) {
    const session = '11111111-1111-4111-8111-111111111111';
    const id = spaceSessionId(session, agent);
    expect(id).toHaveLength(session.length + 2);
    for (const place of ['viewing', 'hosting-from-lobby', 'lobby'] as const) {
      const client = spacePresenceClientId(id, place);
      expect(keyValueRoomClientKeywords(session, client).queue).toBeTruthy();
    }
    expect(sessionDeviceKind(id)).toBe(kind);
    const devices = memberDevices(
      [{ id: 'me', clientId: id }],
      { me: { clientId: id, token: 'private' } },
      'me',
      id
    );
    expect(devices('me').connected).toEqual([
      { here: true, inControl: true, kind },
    ]);
  }
  expect(spaceSessionId('legacy', null)).toBe('legacy');
  expect(spaceSessionId('legacy', 'unknown')).toBe('legacy');
  expect(sessionDeviceKind('session.device-made-up')).toBeUndefined();
});
