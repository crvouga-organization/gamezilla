import { expect, test } from 'bun:test';
import { isSpaceClientId } from '@product/app-module-shared/space-client-id';
import {
  type SpaceDeviceKind,
  sessionDeviceKind,
  spaceDeviceClientId,
  spacePresenceClientId,
  spaceSessionId,
} from '@product/spaces-device-shared/space-presence-client-id';

const SESSION_ID = '22d885cc-d1ce-4754-813e-8e56e6071f3e';

const USER_AGENTS: Readonly<Record<SpaceDeviceKind, string>> = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 20_1 like Mac OS X)',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 20_1 like Mac OS X)',
  android: 'Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/150.0.0.0',
  edge: 'Mozilla/5.0 (Windows NT 10.0) Chrome/150.0.0.0 Edg/150.0.0.0',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Firefox/150.0',
  chrome: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/150.0.0.0 Safari/537.36',
  safari: 'Mozilla/5.0 (Macintosh) Version/26.0 Safari/605.1.15',
};

test('a host or guest out on the lobby screens maps to the same device client id', () => {
  for (const place of ['viewing', 'hosting-from-lobby', 'lobby'] as const)
    expect(spaceDeviceClientId(spacePresenceClientId('device-1', place))).toBe(
      'device-1'
    );
});

test('the server accepts the id every browser gives itself', () => {
  for (const [kind, agent] of Object.entries(USER_AGENTS)) {
    const session = spaceSessionId(SESSION_ID, agent);
    expect(sessionDeviceKind(session) ?? 'unknown').toBe(kind);
    for (const place of ['viewing', 'hosting-from-lobby', 'lobby'] as const)
      expect(isSpaceClientId(spacePresenceClientId(session, place))).toBe(true);
  }
});
