// @io-wall-ok clock timers random

import { expect } from 'bun:test';
import { crossOriginFetch } from '@apps/product-ts/cross-origin-fetch';
import { createAppBearerTokenStore } from '@libs/app-root-shared-ts/auth-client-storage';
import { refreshAuth } from '@libs/auth-shared-ts/refresh-auth-fetch';
import { ANON_ID_HEADER } from '@libs/auth-shared-ts/session-middleware';
import { syncProtocolHeaders } from '@libs/harness-ts/app-build';
import { createInhouseAuthClient } from '@pkgs/auth-inhouse-client-ts/create-inhouse-auth-client';
import {
  type AuthClientStorage,
  createInMemoryAuthClientStorage,
} from '@pkgs/auth-inhouse-shared-ts/bearer-token-store';
import { requestSyntheticMonitorSignIn } from '@pkgs/auth-inhouse-shared-ts/synthetic-monitor';
import { wallClock, wallTimers } from '@pkgs/clock-shared-ts/wall';
import { Then } from './define';
import type { LiveWorld } from './live-world';
import { requireSecret } from './live-world';

const SSO_CALLBACK_PATH = '/sso-callback';

type MonitorSession = {
  readonly bearerToken: string;
  readonly deviceId: string;
};

type SyncQueryItem = {
  readonly name: string;
  readonly params?: Readonly<Record<string, unknown>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function webAuthClient(
  w: LiveWorld,
  storage: AuthClientStorage,
  providerAnswer: string | null = null
) {
  const bearerStore = createAppBearerTokenStore(storage);
  const client = createInhouseAuthClient({
    baseURL: w.origins.api,
    clock: wallClock,
    timers: wallTimers,
    fetch: crossOriginFetch(w.http, w.origins.web),
    bearerStore,
    openAuthSession: () =>
      Promise.resolve(
        providerAnswer === null
          ? { type: 'cancel' as const }
          : { type: 'success' as const, url: providerAnswer }
      ),
    callbackUrl: `${w.origins.web}${SSO_CALLBACK_PATH}`,
  });
  return { client, bearerStore };
}

async function signInMonitorSession(w: LiveWorld): Promise<MonitorSession> {
  const issued = await requestSyntheticMonitorSignIn({
    http: w.http,
    apiOrigin: w.origins.api,
    apiPathPrefix: '/api',
    token: requireSecret('SYNTHETIC_MONITOR_TOKEN'),
    callbackUrl: `${w.origins.web}${SSO_CALLBACK_PATH}`,
  });
  const storage = createInMemoryAuthClientStorage();
  const { client, bearerStore } = webAuthClient(w, storage, issued.redirectUrl);
  w.afterwards(() => webAuthClient(w, storage).client.signOut());
  await client.signIn('google');
  const bearerToken = await bearerStore.read();
  expect(bearerToken, 'monitor sign-in left no bearer token').not.toBeNull();
  const token = bearerToken ?? '';
  const deviceId = crypto.randomUUID();
  await refreshAuth({
    apiUrl: w.origins.api,
    bearerToken: token,
    deviceId,
    fetchFn: crossOriginFetch(w.http, w.origins.web),
    deviceSnapshot: {},
  });
  return { bearerToken: token, deviceId };
}

async function postSyncQueries(
  w: LiveWorld,
  session: MonitorSession,
  queries: readonly SyncQueryItem[]
): Promise<readonly Record<string, unknown>[]> {
  const fetchFn = crossOriginFetch(w.http, w.origins.web);
  const response = await fetchFn(`${w.origins.api}/api/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...syncProtocolHeaders(),
      [ANON_ID_HEADER]: session.deviceId,
      Authorization: `Bearer ${session.bearerToken}`,
    },
    body: JSON.stringify({ queries }),
  });
  const raw: unknown = await response.json();
  expect(
    response.status,
    `POST /api/query returned ${String(response.status)}`
  ).toBe(200);
  expect(isRecord(raw), 'query response was not a JSON object').toBe(true);
  const responses = isRecord(raw) ? raw['responses'] : undefined;
  expect(Array.isArray(responses), 'query responses missing').toBe(true);
  if (!Array.isArray(responses)) return [];
  expect(responses).toHaveLength(queries.length);
  return responses.filter(isRecord);
}

async function expectUnauthenticatedObservatoryRejection(
  w: LiveWorld,
  path: string,
  body?: Readonly<Record<string, unknown>>
): Promise<void> {
  const fetchFn = crossOriginFetch(w.http, w.origins.web);
  const response = await fetchFn(`${w.origins.api}${path}`, {
    method: 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await response.body?.cancel();
  expect(
    response.status,
    `POST ${path} without auth returned ${String(response.status)}`
  ).toBe(401);
}

Then(
  'a signed-in person can load their friends list and friend requests',
  async (w) => {
    const session = await signInMonitorSession(w);
    const items: readonly SyncQueryItem[] = [
      { name: 'friendships' },
      { name: 'friendRequests' },
      { name: 'userBlocks' },
    ];
    const results = await postSyncQueries(w, session, items);
    for (const [index, result] of results.entries()) {
      expect(
        result['status'],
        `query ${items[index]?.name ?? String(index)} status`
      ).toBe('ok');
    }
  }
);

Then(
  'a signed-in person can load their profile and privacy status',
  async (w) => {
    const session = await signInMonitorSession(w);
    const items: readonly SyncQueryItem[] = [
      { name: 'ownProfile' },
      { name: 'ownPrivacySettings' },
      { name: 'ownAccountPrivacy' },
    ];
    const results = await postSyncQueries(w, session, items);
    for (const [index, result] of results.entries()) {
      expect(
        result['status'],
        `query ${items[index]?.name ?? String(index)} status`
      ).toBe('ok');
    }
  }
);

Then(
  'the User Observatory turns away people who are not signed in or lack permission',
  async (w) => {
    await expectUnauthenticatedObservatoryRejection(
      w,
      '/api/observatory-live/heartbeat',
      { place: 'spaces', activity: 'browsing', game: null }
    );
    await expectUnauthenticatedObservatoryRejection(
      w,
      '/api/observatory-live/frame',
      { html: '', capturedAtMs: 0 }
    );
    await expectUnauthenticatedObservatoryRejection(
      w,
      '/api/observatory-live/end'
    );
    const session = await signInMonitorSession(w);
    const results = await postSyncQueries(w, session, [
      { name: 'observatory.onlineNow', params: { filter: 'all' } },
    ]);
    expect(results[0]?.['status']).toBe('denied');
  }
);

Then(
  'the Synthetic Population turns away people who are not signed in or lack permission',
  async (w) => {
    const fetchFn = crossOriginFetch(w.http, w.origins.web);
    const anonResponse = await fetchFn(`${w.origins.api}/api/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...syncProtocolHeaders(),
        [ANON_ID_HEADER]: crypto.randomUUID(),
      },
      body: JSON.stringify({
        queries: [{ name: 'syntheticPopulation.overview', params: {} }],
      }),
    });
    await anonResponse.body?.cancel();
    expect(anonResponse.status).toBe(401);
    const session = await signInMonitorSession(w);
    const results = await postSyncQueries(w, session, [
      { name: 'syntheticPopulation.overview', params: {} },
    ]);
    expect(results[0]?.['status']).toBe('denied');
  }
);
