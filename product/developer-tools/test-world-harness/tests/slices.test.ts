import { describe, expect, test } from 'bun:test';
import type { SubClient } from '@product/app-module-client/client';
import type { SubServer } from '@product/app-module-shared/server';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import {
  composeHarnessSlices,
  PLATFORM_HARNESS_SLICES,
} from '@product/test-world-harness/slices';

function client(name: string): SubClient {
  return { name, routes: [] };
}

function server(name: string): SubServer {
  return { name };
}

const PROFILE: HarnessSlice = { name: 'profile', client: client('profile') };
const NOTIFICATIONS: HarnessSlice = {
  name: 'notifications',
  client: client('notifications'),
  server: () => server('notifications'),
};
const FRIENDS: HarnessSlice = {
  name: 'friends',
  client: client('friends'),
  server: () => server('friends'),
};

async function unexpectedRoomService(): Promise<never> {
  throw new Error('slice composition must not call room services');
}

const rooms = {
  setAvailability: unexpectedRoomService,
  read: unexpectedRoomService,
  hasAuthority: unexpectedRoomService,
  send: unexpectedRoomService,
  disconnect: unexpectedRoomService,
  sendAndDisconnect: unexpectedRoomService,
  eraseIdentity: unexpectedRoomService,
};

describe('composeHarnessSlices', () => {
  test('folds in production order, whatever order the suite lists', () => {
    const composition = composeHarnessSlices('probe', [
      NOTIFICATIONS,
      FRIENDS,
      PROFILE,
    ]);
    expect(composition.clients.map((c) => c.name)).toEqual([
      'harness-home',
      'profile',
      'friends',
      'notifications',
      'permissions',
    ]);
    expect(
      composition.servers({ billing: null, rooms }).map((s) => s.name)
    ).toEqual(['friends', 'notifications', 'permissions']);
  });

  test('always includes the platform subs', () => {
    const composition = composeHarnessSlices('probe', []);
    expect([...composition.app.subNames].sort()).toEqual(
      PLATFORM_HARNESS_SLICES.map((s) => s.sub?.name ?? '').sort()
    );
  });

  test("a suite's slice replaces the platform's slice for the same sub", () => {
    const permissions: HarnessSlice = {
      name: 'permissions',
      server: () => server('permissions'),
    };
    const composition = composeHarnessSlices('probe', [permissions]);
    expect(
      composition.servers({ billing: null, rooms }).map((s) => s.name)
    ).toEqual(['permissions']);
  });

  test('rejects a slice listed twice', () => {
    expect(() => composeHarnessSlices('probe', [FRIENDS, FRIENDS])).toThrow(
      /duplicate slice 'friends'/
    );
  });

  test('a composition without rooms declares no room node', () => {
    const composition = composeHarnessSlices('probe', [PROFILE]);
    expect(composition.roomNode).toBeUndefined();
  });
});
