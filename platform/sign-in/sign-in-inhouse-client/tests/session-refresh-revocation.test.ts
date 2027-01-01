import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import {
  createBearerTokenStore,
  createInMemoryAuthClientStorage,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';

const BASE_URL = 'http://auth.test';
const BEARER_KEY = 'myapp.auth.bearer';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 200; turn++) await Promise.resolve();
}

describe('session refresh waits for owed sign-out revocations', () => {
  test('refresh does not resolve while a held revocation is still in flight', async () => {
    const time = createHarnessClock();
    const gate = Promise.withResolvers<void>();
    const revoked: string[] = [];
    const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/sign-out')) {
        await gate.promise;
        const bearer = new Headers(init?.headers).get('authorization') ?? '';
        revoked.push(bearer.replace(/^Bearer /, ''));
        return Response.json({ ok: true });
      }
      return new Response('{}', { status: 401 });
    };
    const storage = createInMemoryAuthClientStorage();
    const bearerStore = createBearerTokenStore({
      storage,
      storageKey: BEARER_KEY,
    });
    const port = createInhouseAuthClient({
      baseURL: BASE_URL,
      ...time,
      fetch,
      bearerStore,
      callbackUrl: 'myapp://callback',
    });
    await settle();
    await bearerStore.write('session-a');
    await bearerStore.holdRevocation('session-a');

    const refreshing = port.getFreshToken({ skipCache: true });
    let settled = false;
    void refreshing.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      }
    );
    await settle();
    expect(settled).toBe(false);
    expect(revoked).toEqual([]);

    gate.resolve();
    await refreshing;
    expect(settled).toBe(true);
    expect(revoked).toEqual(['session-a']);
    expect(await bearerStore.pendingRevocations()).toEqual([]);
  });
});

function checkingDevice() {
  const bearerStore = createBearerTokenStore({ storageKey: BEARER_KEY });
  let answer: () => Promise<Response>;
  const port = createInhouseAuthClient({
    baseURL: BASE_URL,
    ...createHarnessClock(),
    callbackUrl: 'myapp://callback',
    bearerStore,
    fetch: () => answer(),
  });
  return {
    bearerStore,
    port,
    check: (next: () => Promise<Response>) => {
      answer = next;
      return port.session.refresh();
    },
  };
}

test.each([429, 503, 200])(
  'a session check without a usable answer (%i) neither signs in nor signs out',
  async (status) => {
    const { bearerStore, port, check } = checkingDevice();
    await bearerStore.write('session-a');
    const unavailable = async () => Response.json({}, { status });
    await check(unavailable);
    expect(port.session.getSnapshot().session).toBeNull();
    expect(port.session.getSnapshot().error).toBeInstanceOf(Error);
    await check(async () => Response.json({ user: { id: 'alice' } }));
    const verified = port.session.getSnapshot();
    expect(verified.session?.externalUserId).toBe('alice');
    await check(unavailable);
    expect(port.session.getSnapshot()).toBe(verified);
    expect(await port.getFreshToken()).toBe('session-a');

    await bearerStore.write('session-b');
    await check(unavailable);
    expect(port.session.getSnapshot().session).toBeNull();
    expect(port.session.getSnapshot().error).toBeInstanceOf(Error);
  }
);

test.each([401, 403])(
  'a late %i can only revoke the session that was checked',
  async (status) => {
    const { bearerStore, port, check } = checkingDevice();
    await bearerStore.write('previous');
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<Response>();
    const oldCheck = check(() => {
      started.resolve();
      return pending.promise;
    });
    await started.promise;
    await bearerStore.write('new-session');
    await check(async () => Response.json({ user: { id: 'alice' } }));
    pending.resolve(Response.json({}, { status }));
    await oldCheck;
    expect(await port.getFreshToken()).toBe('new-session');
    expect(port.session.getSnapshot().session?.externalUserId).toBe('alice');
    await check(async () => Response.json({}, { status }));
    expect(await port.getFreshToken()).toBeNull();
    expect(port.session.getSnapshot()).toEqual({
      isHydrated: true,
      session: null,
      error: null,
    });
  }
);
