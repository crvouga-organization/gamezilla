import { describe, expect, test } from 'bun:test';
import { createHarnessAdapters } from '@platform/uuid-shared/harness-adapters';
import { createRoomApp } from '@product/app-root-server/room-route';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';
import { ANON_ID_HEADER } from '@product/auth-shared/auth-context';
import { SessionAuth } from '@product/auth-shared/session-middleware';
import {
  INSTALL_ID,
  knowsNobody,
  NO_BEARER_AUTH_SERVER,
  recordingRoomHost,
  requestStore,
  SESSION_BEARER,
} from './room-gateway.fixture';

const REFUSALS: readonly number[] = [401, 403];

const TOO_SLOW = 'canceling statement due to statement timeout';

const ASKING: readonly (readonly [string, () => Request])[] = [
  ['a guest who asks to be let in', () => atTheDoor({})],
  ['a guest who comes in', () => atTheDoor({ upgrade: 'websocket' })],
  ['somebody signed in who asks for a ticket', forATicket],
];

function atTheDoor(headers: Readonly<Record<string, string>>): Request {
  const asked = new URLSearchParams({
    topic: 'space:the-space',
    anonId: INSTALL_ID,
  });
  return new Request(`https://api.example.test/room?${asked}`, { headers });
}

function forATicket(): Request {
  return new Request('https://api.example.test/room/ticket', {
    method: 'POST',
    headers: {
      [ANON_ID_HEADER]: INSTALL_ID,
      Authorization: `Bearer ${SESSION_BEARER}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ topic: 'space:the-space' }),
  });
}

async function ask(request: Request, isDatabaseSlow: boolean) {
  const time = createHarnessAdapters({ seed: 1, startMs: 1_000 });
  const giveUp = () => Promise.reject(new Error(TOO_SLOW));
  const database = isDatabaseSlow
    ? { ...knowsNobody, query: giveUp, transaction: giveUp }
    : knowsNobody;
  const signIns = {
    ...NO_BEARER_AUTH_SERVER,
    verifySessionToken: () =>
      isDatabaseSlow ? giveUp() : Promise.resolve(null),
  };
  const host = recordingRoomHost();
  const app = createRoomApp(() => Promise.resolve([])).onError((_error, c) =>
    c.json({ error: 'Internal server error' }, 500)
  );
  const { status } = await apiRequestAsyncLocalStorage.run(
    requestStore(time, database, new SessionAuth(signIns, time)),
    async () => app.request(request, {}, { ROOM: host.ROOM })
  );
  return { status, forwarded: host.forwarded.length };
}

describe('room gateway: while the database cannot say who somebody is', () => {
  // regression: a-room-turned-people-away-because-of-the-database
  test.each(ASKING)('%s is not turned away for good', async (_who, asking) => {
    const { status, forwarded } = await ask(asking(), true);
    expect(REFUSALS).not.toContain(status);
    expect(status).toBeGreaterThanOrEqual(500);
    expect(forwarded).toBe(0);
  });

  test.each(ASKING)(
    '%s is turned away when nobody knows them',
    async (_who, asking) => {
      const { status, forwarded } = await ask(asking(), false);
      expect(REFUSALS).toContain(status);
      expect(forwarded).toBe(0);
    }
  );
});
