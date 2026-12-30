// @io-wall-ok clock timers random

import { expect } from 'bun:test';
import { crossOriginFetch } from '@apps/stack/cross-origin-fetch';
import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import {
  type AuthClientStorage,
  createInMemoryAuthClientStorage,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { requestSyntheticMonitorSignIn } from '@platform/sign-in-inhouse-shared/synthetic-monitor';
import { createAppBearerTokenStore } from '@product/app-root-shared/auth-client-storage';
import { refreshAuth } from '@product/auth-shared/refresh-auth-fetch';
import { ANON_ID_HEADER } from '@product/auth-shared/session-middleware';
import { syncProtocolHeaders } from '@product/test-world-harness/app-build';
import type { LiveWorld } from './live-world';
import { requireSecret } from './live-world';

const SSO_CALLBACK_PATH = '/sso-callback';

export type MonitorSession = {
  readonly bearerToken: string;
  readonly deviceId: string;
};

export type SyncQueryItem = {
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

export async function signInMonitorSession(
  w: LiveWorld
): Promise<MonitorSession> {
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

function sampledTraceparent(): string {
  const id = () => crypto.randomUUID().replaceAll('-', '');
  return `00-${id()}-${id().slice(0, 16)}-01`;
}

export async function postSyncQueries(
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
      traceparent: sampledTraceparent(),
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
