import { describe, expect, test } from 'bun:test';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { SPACE_CLIENT_DEVICE_CODES } from '@product/app-module-shared/room-schema';
import {
  createRoomApp,
  ROOM_ACTOR_CLIENT_ID_HEADER,
} from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  ACCOUNT_ID,
  INSTALL_ID,
  knowsNobody,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
} from './room-gateway.fixture';

const SPACE_TOPIC = 'space:the-space';
const MATCH_TOPIC = `chess-match:${ACCOUNT_ID}`;
const DEVICE_CLIENT_ID = '22d885cc-d1ce-4754-813e-8e56e6071f3e';

function plainStore() {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  return requestStore(
    time,
    knowsNobody,
    new SessionAuth(NO_BEARER_AUTH_SERVER, time)
  );
}

async function upgradeWithClientId(args: {
  readonly topic: string;
  readonly grants: readonly string[];
  readonly queryClientId?: string;
  readonly headerClientId?: string;
}) {
  const host = recordingRoomHost();
  const app = createRoomApp(() => Promise.resolve(args.grants));
  const params = new URLSearchParams({
    topic: args.topic,
    anonId: INSTALL_ID,
  });
  if (args.queryClientId !== undefined)
    params.set('clientId', args.queryClientId);
  const headers: Record<string, string> = { upgrade: 'websocket' };
  if (args.headerClientId !== undefined)
    headers[ROOM_ACTOR_CLIENT_ID_HEADER] = args.headerClientId;
  const response = await apiRequestAsyncLocalStorage.run(plainStore(), () =>
    app.request(`/room?${params}`, { headers }, { ROOM: host.ROOM })
  );
  return {
    status: response.status,
    clientId: host.forwarded[0]?.headers.get(ROOM_ACTOR_CLIENT_ID_HEADER),
  };
}

describe('room gateway: space clientIds that name the kind of device', () => {
  // regression: new-sessions-lose-control-of-their-space
  test('forwards clientIds that name the kind of device for space rooms', async () => {
    for (const [, code] of SPACE_CLIENT_DEVICE_CODES) {
      for (const prefix of ['', 'away:', 'lobby:']) {
        const clientId = `${prefix}${DEVICE_CLIENT_ID}.${code}`;
        const result = await upgradeWithClientId({
          topic: SPACE_TOPIC,
          grants: ['spaces:participate'],
          queryClientId: clientId,
        });
        expect(result).toEqual({ status: 200, clientId });
      }
    }
  });

  test('drops clientIds with a malformed or unknown kind of device', async () => {
    for (const clientId of [
      '',
      'not-a-uuid.c',
      `${DEVICE_CLIENT_ID}.`,
      `${DEVICE_CLIENT_ID}.x`,
      `${DEVICE_CLIENT_ID}.c.c`,
    ]) {
      const result = await upgradeWithClientId({
        topic: SPACE_TOPIC,
        grants: ['spaces:participate'],
        queryClientId: clientId,
      });
      expect(result).toEqual({ status: 200, clientId: null });
    }
  });

  // regression: match-room-forgets-the-device-of-its-player
  test('forwards the kind of device on match rooms, so a player stays the device in control', async () => {
    for (const [, code] of SPACE_CLIENT_DEVICE_CODES) {
      const clientId = `${DEVICE_CLIENT_ID}.${code}`;
      const result = await upgradeWithClientId({
        topic: MATCH_TOPIC,
        grants: ['chess:multiplayer-watch'],
        queryClientId: clientId,
      });
      expect(result).toEqual({ status: 200, clientId });
    }
  });

  test('drops a malformed or unknown kind of device on match rooms', async () => {
    for (const clientId of [
      'not-a-uuid.c',
      `${DEVICE_CLIENT_ID}.x`,
      `${DEVICE_CLIENT_ID}.c.c`,
      `away:${DEVICE_CLIENT_ID}.c`,
    ]) {
      const result = await upgradeWithClientId({
        topic: MATCH_TOPIC,
        grants: ['chess:multiplayer-watch'],
        queryClientId: clientId,
      });
      expect(result).toEqual({ status: 200, clientId: null });
    }
  });
});

describe('room gateway: space presence clientId prefixes', () => {
  test('forwards bare, away:, and lobby: UUID clientIds for space rooms', async () => {
    for (const clientId of [
      DEVICE_CLIENT_ID,
      `away:${DEVICE_CLIENT_ID}`,
      `lobby:${DEVICE_CLIENT_ID}`,
    ]) {
      const result = await upgradeWithClientId({
        topic: SPACE_TOPIC,
        grants: ['spaces:participate'],
        queryClientId: clientId,
      });
      expect(result).toEqual({ status: 200, clientId });
    }
  });

  test('forwards away: and lobby: UUID clientIds supplied in the header for space rooms', async () => {
    for (const clientId of [
      `away:${DEVICE_CLIENT_ID}`,
      `lobby:${DEVICE_CLIENT_ID}`,
    ]) {
      const result = await upgradeWithClientId({
        topic: SPACE_TOPIC,
        grants: ['spaces:participate'],
        headerClientId: clientId,
      });
      expect(result).toEqual({ status: 200, clientId });
    }
  });

  test('drops malformed or unknown-prefix clientIds for space rooms', async () => {
    for (const clientId of [
      'not-a-uuid',
      'away:not-a-uuid',
      'lobby:not-a-uuid',
      `away:away:${DEVICE_CLIENT_ID}`,
      `other:${DEVICE_CLIENT_ID}`,
    ]) {
      const result = await upgradeWithClientId({
        topic: SPACE_TOPIC,
        grants: ['spaces:participate'],
        queryClientId: clientId,
      });
      expect(result).toEqual({ status: 200, clientId: null });
    }
  });

  test('rejects space presence prefixes on non-space match rooms', async () => {
    const prefixed = await upgradeWithClientId({
      topic: MATCH_TOPIC,
      grants: ['chess:multiplayer-watch'],
      queryClientId: `away:${DEVICE_CLIENT_ID}`,
    });
    expect(prefixed).toEqual({ status: 200, clientId: null });

    const bare = await upgradeWithClientId({
      topic: MATCH_TOPIC,
      grants: ['chess:multiplayer-watch'],
      queryClientId: DEVICE_CLIENT_ID,
    });
    expect(bare).toEqual({ status: 200, clientId: DEVICE_CLIENT_ID });
  });
});
