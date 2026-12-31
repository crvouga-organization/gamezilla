import { afterEach, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionState,
} from '@platform/sign-in-shared/auth-session-state';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import {
  SIGN_IN_TRUSTED_FOR_MS,
  triggerImmediateSessionRevalidation,
} from '@product/auth-client/auth-bridge';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
  createAuthBridgeRefs,
  isRefreshDue,
  mustReadSessionAtBoot,
  resolveWarmBootRefreshedAt,
} from '@product/auth-client/auth-bridge-refresh';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_EXPIRES_AT_KEY,
  SESSION_EXTERNAL_USER_ID_KEY,
  SESSION_REFRESHED_AT_KEY,
  SESSION_TOKEN_KEY,
  SIGNED_OUT_NOTICE_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { cleanup } from '@solidjs/testing-library';
import { mountBridge, renderBridge, settle } from './auth-bridge-fixture';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const START_MS = 1_000_000;

function daysFromStart(days: number): string {
  return new Date(START_MS + days * DAY_MS).toISOString();
}

async function passHours(
  app: Awaited<ReturnType<typeof mountBridge>>,
  hours: number
): Promise<void> {
  for (let hour = 0; hour < hours; hour += 1) {
    app.time.clock.advance(HOUR_MS);
    await settle();
  }
}

test('an app left open asks about its sign-in once a week, and never while it is in the background', async () => {
  expect(SIGN_IN_TRUSTED_FOR_MS).toBe(7 * DAY_MS);
  const app = await mountBridge({
    initialNowMs: START_MS,
    expiresAt: daysFromStart(30),
  });
  expect(app.refreshPosts()).toBe(1);

  await passHours(app, 7 * 24 - 1);
  expect(app.refreshPosts()).toBe(1);
  await passHours(app, 1);
  expect(app.refreshPosts()).toBe(2);

  app.control.setForeground(false);
  await passHours(app, 8 * 24);
  expect(app.refreshPosts()).toBe(2);

  app.control.setForeground(true);
  await settle();
  expect(app.refreshPosts()).toBe(3);
  expect(app.sessionRevalidates()).toBe(0);
  app.view.unmount();
});

test('an app left open asks about its sign-in once it is about to lapse', async () => {
  const app = await mountBridge({
    initialNowMs: START_MS,
    expiresAt: new Date(START_MS + 5 * HOUR_MS).toISOString(),
  });
  expect(app.refreshPosts()).toBe(1);
  await passHours(app, 4);
  expect(app.refreshPosts()).toBe(1);
  await passHours(app, 1);
  expect(app.refreshPosts()).toBe(2);
  app.view.unmount();
});

test('coming back to the app asks about its sign-in only after a week or when it is about to lapse', async () => {
  const app = await mountBridge({
    initialNowMs: START_MS,
    expiresAt: daysFromStart(30),
  });
  expect(app.refreshPosts()).toBe(1);

  app.control.setForeground(false);
  app.time.clock.advance(6 * DAY_MS);
  app.control.setForeground(true);
  await settle();
  expect(app.refreshPosts()).toBe(1);

  app.control.setForeground(false);
  app.time.clock.advance(DAY_MS);
  app.control.setForeground(true);
  await settle();
  expect(app.refreshPosts()).toBe(2);
  app.view.unmount();

  const expiringApp = await mountBridge({
    initialNowMs: START_MS,
    expiresAt: new Date(START_MS + 30_000).toISOString(),
  });
  expect(expiringApp.refreshPosts()).toBe(1);
  expiringApp.control.setForeground(false);
  expiringApp.time.clock.advance(10_000);
  expiringApp.control.setForeground(true);
  await settle();
  expect(expiringApp.refreshPosts()).toBe(2);
  expiringApp.view.unmount();
});

test('opening the app again within a week of its last check asks nothing about the sign-in', async () => {
  const firstBoot = await mountBridge({
    initialNowMs: START_MS,
    expiresAt: daysFromStart(30),
  });
  expect(firstBoot.refreshPosts()).toBe(1);
  expect(firstBoot.store.getValue(SESSION_REFRESHED_AT_KEY)).toBe(
    String(START_MS)
  );
  firstBoot.view.unmount();

  const warmReload = await mountBridge({
    initialNowMs: START_MS + 5 * DAY_MS,
    expiresAt: daysFromStart(30),
    backingStorage: firstBoot.backing,
  });
  expect(warmReload.refreshPosts()).toBe(0);

  warmReload.control.setForeground(false);
  warmReload.time.clock.advance(DAY_MS);
  warmReload.control.setForeground(true);
  await settle();
  expect(warmReload.refreshPosts()).toBe(0);

  warmReload.control.setForeground(false);
  warmReload.time.clock.advance(DAY_MS);
  warmReload.control.setForeground(true);
  await settle();
  expect(warmReload.refreshPosts()).toBe(1);
  warmReload.view.unmount();
});

async function reopenUnread(args: {
  readonly minutesSinceCheck: number;
  readonly keptToken?: string;
}) {
  const backing = createInMemorySecureStorage();
  const store = createSecureStorageStore(backing);
  await store.write(SESSION_TOKEN_KEY, 'tok-1');
  await store.write(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, 'acc-1');
  await store.write(SESSION_EXPIRES_AT_KEY, daysFromStart(30));
  await store.write(SESSION_REFRESHED_AT_KEY, String(START_MS));
  let refreshPosts = 0;
  let sessionReads = 0;
  const view = renderBridge({
    time: createHarnessClock({
      startMs: START_MS + args.minutesSinceCheck * 60_000,
    }),
    control: createControllableLifecycle({ foreground: true }),
    store,
    fetchFn: async () => {
      refreshPosts += 1;
      return Response.json({ accountId: 'acc-1' });
    },
    port: {
      ...authClientPortDouble({
        provider: 'test',
        session: {
          getSnapshot: () => AUTH_SESSION_INITIAL,
          subscribe: () => () => undefined,
          refresh: async () => {
            sessionReads += 1;
          },
        },
      }),
      getFreshToken: () => Promise.resolve(args.keptToken ?? 'tok-1'),
    },
  });
  await settle();
  view.unmount();
  return { refreshPosts, sessionReads };
}

test('a reopened app reads its session only while the sign-in is new enough to prove who someone is', async () => {
  expect(await reopenUnread({ minutesSinceCheck: 9 })).toEqual({
    refreshPosts: 0,
    sessionReads: 1,
  });
  expect(await reopenUnread({ minutesSinceCheck: 10 })).toEqual({
    refreshPosts: 0,
    sessionReads: 0,
  });
});

test('mustReadSessionAtBoot forces GET /api/auth/session throughout the 10-minute SIGN_IN_PROOF_LASTS_MS window', async () => {
  const proofWindowMs = 10 * 60 * 1000;
  expect(await reopenUnread({ minutesSinceCheck: 0 })).toEqual({
    refreshPosts: 0,
    sessionReads: 1,
  });
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await store.write(SESSION_TOKEN_KEY, 'tok-1');
  await store.write(SESSION_REFRESHED_AT_KEY, String(START_MS));
  const port = { getFreshToken: () => Promise.resolve('tok-1') };
  const makeDeps = (nowMs: number): AuthBridgeRefreshDeps => {
    const { timers } = createHarnessClock({ startMs: nowMs });
    return {
      apiUrl: 'http://localhost',
      deviceId: '11111111-1111-4111-8111-111111111111',
      fetchFn: async () => Response.json({}),
      store,
      log: createNoopLogger(),
      timers,
      createId: () => '22222222-2222-4222-8222-222222222222',
      now: () => nowMs,
      ...createAuthBridgeRefs(timers),
    };
  };
  expect(
    await mustReadSessionAtBoot(makeDeps(START_MS + proofWindowMs - 1), port)
  ).toBe(true);
  expect(
    await mustReadSessionAtBoot(makeDeps(START_MS + proofWindowMs), port)
  ).toBe(false);
});

test('a reopened app reads its session when it kept another sign-in than the one in use', async () => {
  expect(
    await reopenUnread({ minutesSinceCheck: 60, keptToken: 'tok-2' })
  ).toEqual({ refreshPosts: 0, sessionReads: 1 });
});

function endedPort(error: Error | null): AuthClientPort {
  const state: AuthSessionState = { isHydrated: true, error, session: null };
  return authClientPortDouble({
    provider: 'test',
    session: {
      getSnapshot: () => state,
      subscribe: () => () => undefined,
      refresh: async () => undefined,
    },
  });
}

async function reopenWithoutSession(args: {
  readonly server: 'accepts the sign-in' | 'refuses the sign-in';
  readonly error: Error | null;
}) {
  const farExpiry = new Date(1_000_000 + 2 * 60 * 60 * 1000).toISOString();
  const lastRun = await mountBridge({
    initialNowMs: 1_000_000,
    expiresAt: farExpiry,
  });
  lastRun.view.unmount();
  await lastRun.store.write(SESSION_EXTERNAL_USER_ID_KEY, 'ext-1');
  const asked: string[] = [];
  const time = createHarnessClock({ startMs: 1_000_000 + 60_000 });
  const store = createSecureStorageStore(lastRun.backing);
  const view = renderBridge({
    time,
    control: createControllableLifecycle({ foreground: true }),
    store,
    fetchFn: async (input) => {
      const { pathname } = new URL(String(input), 'http://localhost');
      asked.push(pathname);
      if (pathname.endsWith('/identity/refresh'))
        return args.server === 'accepts the sign-in'
          ? Response.json({ accountId: 'acc-1' })
          : Response.json({ error: 'session ended' }, { status: 401 });
      return Response.json({ userId: 'guest-1', isAnon: true });
    },
    port: endedPort(args.error),
  });
  await settle();
  const kept = {
    token: store.getValue(SESSION_TOKEN_KEY),
    account: store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY),
    expiresAt: store.getValue(SESSION_EXPIRES_AT_KEY),
    externalUserId: store.getValue(SESSION_EXTERNAL_USER_ID_KEY),
    notice: store.getValue(SIGNED_OUT_NOTICE_KEY),
  };
  view.unmount();
  return {
    kept,
    refreshes: asked.filter((path) => path.endsWith('/identity/refresh')),
    farExpiry,
  };
}

test('an app opened after its account signed out everywhere leaves the account and says so', async () => {
  const { kept, refreshes } = await reopenWithoutSession({
    server: 'refuses the sign-in',
    error: null,
  });
  expect(refreshes).toHaveLength(1);
  expect(kept.token).toBeNull();
  expect(kept.account).not.toBe('acc-1');
  expect(kept.notice).not.toBeNull();
});

test('an app whose session could not be read keeps an account the server still accepts', async () => {
  const { kept, refreshes, farExpiry } = await reopenWithoutSession({
    server: 'accepts the sign-in',
    error: null,
  });
  expect(refreshes).toHaveLength(1);
  expect(kept).toEqual({
    token: 'tok-1',
    account: 'acc-1',
    expiresAt: farExpiry,
    externalUserId: 'ext-1',
    notice: null,
  });
});

test('an app opened while offline keeps its account and asks nothing', async () => {
  const { kept, refreshes } = await reopenWithoutSession({
    server: 'refuses the sign-in',
    error: new Error('offline'),
  });
  expect(refreshes).toEqual([]);
  expect(kept.token).toBe('tok-1');
  expect(kept.account).toBe('acc-1');
});

test('warm reload refreshes when stale or after immediate session revalidation', async () => {
  const startMs = START_MS;
  const farExpiry = daysFromStart(30);
  const firstBoot = await mountBridge({
    initialNowMs: startMs,
    expiresAt: farExpiry,
  });
  expect(firstBoot.refreshPosts()).toBe(1);
  firstBoot.view.unmount();

  const staleReload = await mountBridge({
    initialNowMs: startMs + SIGN_IN_TRUSTED_FOR_MS,
    expiresAt: farExpiry,
    backingStorage: firstBoot.backing,
  });
  expect(staleReload.refreshPosts()).toBe(1);

  triggerImmediateSessionRevalidation({ reason: 'auth_error_401' });
  await settle();
  expect(staleReload.store.getValue(SESSION_REFRESHED_AT_KEY)).toBeNull();
  staleReload.view.unmount();

  const afterInvalidation = await mountBridge({
    initialNowMs: startMs + SIGN_IN_TRUSTED_FOR_MS + 1_000,
    expiresAt: farExpiry,
    backingStorage: firstBoot.backing,
  });
  expect(afterInvalidation.refreshPosts()).toBe(1);
  afterInvalidation.view.unmount();
});

test('warm reload refreshes when token is near expiry or external user changed', async () => {
  const startMs = 1_000_000;
  const farExpiry = new Date(startMs + 4 * 60 * 60 * 1000).toISOString();
  const nearExpiryBacking = createInMemorySecureStorage();
  const nearExpiry = new Date(startMs + 30_000).toISOString();
  await nearExpiryBacking.setItem(SESSION_TOKEN_KEY, 'tok-1');
  await nearExpiryBacking.setItem(
    DEVICE_ID_KEY,
    '11111111-1111-4111-8111-111111111111'
  );
  await nearExpiryBacking.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, 'acc-1');
  await nearExpiryBacking.setItem(SESSION_EXPIRES_AT_KEY, nearExpiry);
  await nearExpiryBacking.setItem(SESSION_REFRESHED_AT_KEY, String(startMs));

  const expiringReload = await mountBridge({
    initialNowMs: startMs + 5_000,
    expiresAt: nearExpiry,
    backingStorage: nearExpiryBacking,
  });
  expect(expiringReload.refreshPosts()).toBe(1);
  expiringReload.view.unmount();

  const switchedBacking = createInMemorySecureStorage();
  await switchedBacking.setItem(SESSION_TOKEN_KEY, 'tok-1');
  await switchedBacking.setItem(
    DEVICE_ID_KEY,
    '11111111-1111-4111-8111-111111111111'
  );
  await switchedBacking.setItem(LAST_LOCAL_ACCOUNT_ID_KEY, 'acc-1');
  await switchedBacking.setItem(SESSION_EXPIRES_AT_KEY, farExpiry);
  await switchedBacking.setItem(SESSION_EXTERNAL_USER_ID_KEY, 'ext-old');
  await switchedBacking.setItem(SESSION_REFRESHED_AT_KEY, String(startMs));

  const switchedApp = await mountBridge({
    initialNowMs: startMs + 1_000,
    expiresAt: farExpiry,
    externalUserId: 'ext-new',
    backingStorage: switchedBacking,
  });
  expect(switchedApp.refreshPosts()).toBe(1);
  switchedApp.view.unmount();
});

test('AuthBridgeRefresh persists and clears SESSION_REFRESHED_AT_KEY and enforces warm-boot guards', async () => {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  const time = createHarnessClock({ startMs: 2_000_000 });
  const deps: AuthBridgeRefreshDeps = {
    apiUrl: 'http://localhost',
    deviceId: 'device-1',
    fetchFn: async (input) => {
      const url = String(input);
      if (url.includes('/identity/refresh')) {
        return new Response(JSON.stringify({ accountId: 'acc-1' }), {
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ userId: 'anon-1', isAnon: true }), {
        headers: { 'content-type': 'application/json' },
      });
    },
    store,
    log: createNoopLogger(),
    timers: time.timers,
    createId: () => '22222222-2222-4222-8222-222222222222',
    ...createAuthBridgeRefs(time.timers),
  };
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();
  expect(isRefreshDue({ deps, expiresAt: null })).toBe(true);

  deps.now = time.clock.now;
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();

  await new AuthBridgeRefresh(deps).runRefresh({
    token: 'fresh-tok',
    expiresAt: null,
    externalUserId: null,
    force: true,
  });
  expect(store.getValue(SESSION_REFRESHED_AT_KEY)).toBe('2000000');
  expect(isRefreshDue({ deps, expiresAt: null })).toBe(false);
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: 'invalid-date' })).toBe(
    2_000_000
  );

  await store.write(SESSION_REFRESHED_AT_KEY, 'not-a-number');
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();

  await store.write(SESSION_REFRESHED_AT_KEY, String(time.clock.now() + 1_000));
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();

  await store.write(SESSION_REFRESHED_AT_KEY, String(time.clock.now()));
  await new AuthBridgeRefresh(deps).handleSignedOut();
  expect(store.getValue(SESSION_REFRESHED_AT_KEY)).toBeNull();
  expect(resolveWarmBootRefreshedAt({ deps, expiresAt: null })).toBeNull();
});
