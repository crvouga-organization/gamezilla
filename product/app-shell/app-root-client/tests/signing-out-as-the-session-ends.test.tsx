import { afterEach, expect, test } from 'bun:test';
import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup } from '@solidjs/testing-library';
import { signOutFixture } from './sign-out-fixture';

afterEach(cleanup);

const EVERY_POINT = Array.from({ length: 40 }, (_, turn) => turn);
const COUNTING_TAKES = [
  [0, 0],
  [40, 0],
  [0, 40],
  [20, 10],
] as const;
const UNTIL_CALM = 400;

async function turns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) await Promise.resolve();
}

function someIds(): () => string {
  let made = 0;
  return () => {
    made += 1;
    return `44444444-4444-4444-8444-${String(made).padStart(12, '0')}`;
  };
}

function proposedGuest(init: RequestInit | undefined): string {
  const body: unknown = JSON.parse(String(init?.body));
  if (typeof body !== 'object' || body === null || !('userId' in body))
    throw new Error('the device proposed nobody');
  return String(body.userId);
}

function serverWhoseSessionEnds() {
  const end = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();
  const guests: string[] = [];
  let hasEnded = false;
  const over = () =>
    Response.json({ error: 'Invalid or expired session' }, { status: 401 });
  return {
    asked: asked.promise,
    guests,
    endSession: () => {
      hasEnded = true;
      end.resolve();
    },
    respond: (url: string, init: RequestInit | undefined) => {
      if (url.includes('/identity/refresh')) {
        asked.resolve();
        return end.promise.then(over);
      }
      if (url.includes('/auth/session') && hasEnded) return over();
      if (!url.includes('/identity/anon/ensure')) return undefined;
      guests.push(proposedGuest(init));
      return Response.json({ userId: guests[0], isAnon: true });
    },
  };
}

async function deviceAfter(
  signOutAndEnd: (
    signOut: () => Promise<void>,
    endSession: () => void
  ) => Promise<void>,
  countingTakes: readonly number[] = []
) {
  const server = serverWhoseSessionEnds();
  const waits = [...countingTakes];
  const fixture = await signOutFixture({
    online: true,
    hydrated: true,
    providerSession: true,
    respond: server.respond,
    createId: someIds(),
    countUnshared: async () => {
      await turns(waits.shift() ?? 0);
      return 0;
    },
  });
  await server.asked;
  await signOutAndEnd(fixture.signOut, () => {
    server.endSession();
    void fixture.port.session.refresh();
  });
  await turns(UNTIL_CALM);
  const seen = {
    token: fixture.store.getValue(SESSION_TOKEN_KEY),
    device: fixture.store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY),
    server: server.guests[0] ?? null,
    questions: server.guests.length,
  };
  fixture.dispose();
  return seen;
}

// regression: signing-out-as-the-session-ended-left-the-device-without-anybody
test('whenever the session ends during a sign-out, the device and the server know the same guest', async () => {
  const strays: unknown[] = [];
  for (const countingTakes of COUNTING_TAKES) {
    for (const point of EVERY_POINT) {
      const seen = await deviceAfter(async (signOut, endSession) => {
        const done = signOut();
        await turns(point);
        endSession();
        await done;
      }, countingTakes);
      if (seen.server === null || seen.device !== seen.server)
        strays.push({ countingTakes, point, ...seen });
      expect(seen.token).toBeNull();
      expect(seen.questions).toBeLessThanOrEqual(2);
    }
  }
  expect(strays).toEqual([]);
});

// regression: signing-out-as-the-session-ended-left-the-device-without-anybody
test('signing out after the session had ended leaves the device with the guest the server knows', async () => {
  const seen = await deviceAfter(async (signOut, endSession) => {
    endSession();
    await turns(UNTIL_CALM);
    await signOut();
  });
  expect(seen.token).toBeNull();
  expect(seen.server).not.toBeNull();
  expect(seen.device).toBe(seen.server);
});
