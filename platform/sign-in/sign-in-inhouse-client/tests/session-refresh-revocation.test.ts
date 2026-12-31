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
