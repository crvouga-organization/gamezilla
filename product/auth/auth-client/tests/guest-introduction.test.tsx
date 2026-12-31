import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import type { SecureStorage } from '@platform/secure-storage-shared/interface';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  AUTH_SESSION_INITIAL,
  type AuthSessionState,
} from '@platform/sign-in-shared/auth-session-state';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthBridge } from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import {
  isGuestIntroductionOpen,
  isUnmetGuest,
} from '@product/auth-shared/guest-introduction';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import { cleanup, render } from '@solidjs/testing-library';
import { authClientPortDouble } from './auth-client-port-double';

afterEach(cleanup);

const MEMBER = '99999999-9999-4999-8999-999999999999';
const SIGNED_OUT: AuthSessionState = {
  ...AUTH_SESSION_INITIAL,
  isHydrated: true,
};
const SIGNED_IN: AuthSessionState = {
  isHydrated: true,
  error: null,
  session: {
    externalUserId: 'person',
    accountId: MEMBER,
    email: null,
    expiresAt: null,
    authenticatedAt: null,
  },
};

type Introduced = { readonly deviceId: string; readonly accountId: string };

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function serverMeetingGuests() {
  const introduced: Introduced[] = [];
  const asked: string[] = [];
  const doors = { open: Promise.resolve(), refuses: false };
  const fetch: HttpFetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    asked.push(path);
    await doors.open;
    if (doors.refuses) return answer(500, { error: 'not today' });
    if (path !== '/api/identity/anon/ensure')
      return answer(200, { accountId: MEMBER });
    const request = JSON.parse(String(init?.body));
    if (
      typeof request !== 'object' ||
      request === null ||
      !('userId' in request) ||
      typeof request.userId !== 'string'
    )
      throw new Error('Expected a guest user ID');
    const { userId } = request;
    const deviceId = new Headers(init?.headers).get('x-anon-id') ?? '';
    introduced.push({ deviceId, accountId: userId });
    return answer(200, { userId, isAnon: true });
  };
  return { fetch, introduced, asked, doors };
}

function storageSharedByTabs(): () => SecureStorage {
  const kept = createInMemorySecureStorage();
  const tabs = new Set<(key: string) => void>();
  return () => {
    let hear: (key: string) => void = () => undefined;
    const own = (key: string): void => hear(key);
    tabs.add(own);
    const tellOthers = (key: string): void => {
      for (const tab of tabs) if (tab !== own) tab(key);
    };
    return {
      getItem: (key) => kept.getItem(key),
      setItem: async (key, value) => {
        await kept.setItem(key, value);
        tellOthers(key);
      },
      deleteItem: async (key) => {
        await kept.deleteItem(key);
        tellOthers(key);
      },
      subscribe: (listener) => {
        hear = listener;
        return () => tabs.delete(own);
      },
    };
  };
}

function mintIds(): () => string {
  let minted = 0;
  return () => {
    minted += 1;
    return `${String(minted).padStart(8, '0')}-0000-4000-8000-000000000000`;
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}

function sessionThatChanges() {
  let session = SIGNED_OUT;
  const listeners = new Set<() => void>();
  const port = {
    ...authClientPortDouble({
      provider: 'test',
      session: {
        getSnapshot: () => session,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        refresh: async () => undefined,
      },
    }),
    getFreshToken: async () => (session === SIGNED_IN ? 'member-token' : null),
  };
  const publish = async (next: AuthSessionState): Promise<void> => {
    session = next;
    for (const listener of [...listeners]) listener();
    await settle();
  };
  return { port, publish };
}

function openTab(args: {
  readonly storage: SecureStorage;
  readonly server: ReturnType<typeof serverMeetingGuests>;
  readonly createId: () => string;
}) {
  const time = createHarnessClock({ startMs: 1_000_000 });
  const store = createSecureStorageStore(args.storage);
  const demand = createServerDemand();
  const { port, publish } = sessionThatChanges();
  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <AppLifecycleProvider
        value={createControllableLifecycle({ foreground: true }).lifecycle}
      >
        <IdProvider createId={args.createId} random={() => 0.5}>
          <LoggerProvider value={createNoopLogger()}>
            <HttpClientProvider value={{ fetch: args.server.fetch }}>
              <SecureStorageStoreProvider value={store}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'http://localhost' }}
                >
                  <AuthClientProvider port={port}>
                    <AuthBridge serverDemand={demand}>{null}</AuthBridge>
                  </AuthClientProvider>
                </ConfigServiceProvider>
              </SecureStorageStoreProvider>
            </HttpClientProvider>
          </LoggerProvider>
        </IdProvider>
      </AppLifecycleProvider>
    </ClockProvider>
  ));
  return {
    demand,
    store,
    accountId: () => store.getValue(LAST_LOCAL_ACCOUNT_ID_KEY) ?? '',
    pass: async (ms: number): Promise<void> => {
      time.clock.advance(ms);
      await settle();
    },
    lookAtSessionAgain: () => publish({ ...SIGNED_OUT }),
    signIn: () => publish(SIGNED_IN),
  };
}

async function newDevice(server = serverMeetingGuests()) {
  const tab = openTab({
    storage: storageSharedByTabs()(),
    server,
    createId: mintIds(),
  });
  await settle();
  return { ...tab, server };
}

test('a new guest gets an account on their own device and asks nobody', async () => {
  const device = await newDevice();
  expect(device.accountId()).not.toBe('');
  expect(isUnmetGuest(device.store, device.accountId())).toBe(true);
  expect(device.server.asked).toEqual([]);
  expect(device.demand.isNeeded()).toBe(false);
});

test('a guest is introduced under the account they already play with', async () => {
  const device = await newDevice();
  const accountId = device.accountId();
  const deviceId = device.store.getValue(DEVICE_ID_KEY) ?? '';
  device.demand.need('play-together');
  await settle();
  expect(device.server.introduced).toEqual([{ deviceId, accountId }]);
  expect(device.accountId()).toBe(accountId);
  expect(isGuestIntroductionOpen(device.store)).toBe(false);
});

test('a guest counts as unmet until the introduction starts, not until it ends', async () => {
  const server = serverMeetingGuests();
  const answerNow = Promise.withResolvers<void>();
  server.doors.open = answerNow.promise;
  const device = await newDevice(server);
  device.demand.need('play-together');
  await settle();
  expect(isUnmetGuest(device.store, device.accountId())).toBe(false);
  expect(isGuestIntroductionOpen(device.store)).toBe(true);
  answerNow.resolve();
  await settle();
  expect(isGuestIntroductionOpen(device.store)).toBe(false);
});

test('a guest introduced in one tab is known in the other', async () => {
  const server = serverMeetingGuests();
  const tabStorage = storageSharedByTabs();
  const createId = mintIds();
  const first = openTab({ storage: tabStorage(), server, createId });
  await settle();
  const second = openTab({ storage: tabStorage(), server, createId });
  await settle();
  expect(second.accountId()).toBe(first.accountId());
  expect(server.asked).toEqual([]);
  first.demand.need('play-together');
  await settle();
  expect(second.demand.isNeeded()).toBe(true);
  expect(new Set(server.introduced.map((guest) => guest.accountId))).toEqual(
    new Set([first.accountId()])
  );
});

test('someone who signs in elsewhere first is not introduced as a guest', async () => {
  const device = await newDevice();
  await new SessionCapabilityStore(device.store).write({
    token: 'member-token',
    expiresAt: null,
    externalUserId: 'person',
  });
  device.demand.need('session');
  await settle();
  expect(device.server.introduced).toEqual([]);
});

test('a device the server may know asks for its account at once', async () => {
  const server = serverMeetingGuests();
  const storage = storageSharedByTabs()();
  await storage.setItem(DEVICE_ID_KEY, '11111111-1111-4111-8111-111111111111');
  const device = openTab({ storage, server, createId: mintIds() });
  await settle();
  expect(device.demand.isNeeded()).toBe(true);
  expect(server.introduced.map((guest) => guest.deviceId)).toEqual([
    '11111111-1111-4111-8111-111111111111',
  ]);
});

test('a refused introduction is tried again by itself, and no more once it worked', async () => {
  const server = serverMeetingGuests();
  server.doors.refuses = true;
  const device = await newDevice(server);
  device.demand.need('play-together');
  await settle();
  expect(server.introduced).toEqual([]);
  server.doors.refuses = false;
  await device.pass(1_000);
  expect(server.introduced.map((guest) => guest.accountId)).toEqual([
    device.accountId(),
  ]);
  await device.lookAtSessionAgain();
  await device.pass(60_000);
  expect(server.introduced).toHaveLength(1);
});

test('a sign-in closes an introduction the server refused', async () => {
  const server = serverMeetingGuests();
  server.doors.refuses = true;
  const device = await newDevice(server);
  device.demand.need('account-choice');
  await settle();
  expect(isGuestIntroductionOpen(device.store)).toBe(true);
  server.doors.refuses = false;
  await device.signIn();
  expect(device.accountId()).toBe(MEMBER);
  expect(isGuestIntroductionOpen(device.store)).toBe(false);
});
