import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AppLifecycleProvider } from '@platform/device-client/solid';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { HttpClientProvider } from '@platform/http-context-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import { createBearerTokenStore } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { alwaysOnLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { IdProvider } from '@platform/uuid-client/solid';
import { createOfflineAuthClient } from '@product/app-root-client/offline-auth-client';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { AuthBridge } from '@product/auth-client/auth-bridge';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { useSignOut } from '@product/auth-client/use-sign-out';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import { render } from '@solidjs/testing-library';
import { silentOfflineLogger } from './offline-test-logger';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';
export const GUEST_ID = '22222222-2222-4222-8222-222222222222';

type Answer = Promise<Response> | Response | undefined;

type SignOutFixtureOptions = {
  readonly online: boolean;
  readonly hydrated: boolean;
  readonly providerSession: boolean;
  readonly revoke?: () => Promise<Response>;
  readonly refresh?: () => Promise<Response>;
  readonly respond?: (url: string, init: RequestInit | undefined) => Answer;
  readonly createId?: () => string;
  readonly countUnshared?: () => Promise<number>;
};

function scriptedResponse(url: string, options: SignOutFixtureOptions): Answer {
  if (url.includes('/auth/sign-out') && options.revoke) return options.revoke();
  if (url.includes('/identity/refresh') && options.refresh) {
    return options.refresh();
  }
  if (url.includes('/auth/session') && !options.providerSession) {
    return new Response('{}', { status: 503 });
  }
  return undefined;
}

function defaultBody(url: string): unknown {
  if (url.includes('/auth/session')) {
    return { user: { id: 'external-user', email: 'alice@example.test' } };
  }
  if (url.includes('/identity/refresh')) return { accountId: ACCOUNT_ID };
  if (url.includes('/identity/anon/ensure')) {
    return { userId: GUEST_ID, isAnon: true };
  }
  return {};
}

function fixtureFetch(options: SignOutFixtureOptions): HttpFetch {
  return async (input, init) => {
    if (!options.online) throw new HttpNetworkError('offline');
    const url = String(input);
    const scripted =
      options.respond?.(url, init) ?? scriptedResponse(url, options);
    if (scripted !== undefined) return scripted;
    return Response.json(defaultBody(url));
  };
}

async function seededStorage() {
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await store.write(DEVICE_ID_KEY, '33333333-3333-4333-8333-333333333333');
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, ACCOUNT_ID);
  await new SessionCapabilityStore(store).write({
    token: 'saved-session',
    expiresAt: null,
    externalUserId: 'external-user',
  });
  const bearer = createBearerTokenStore({ storageKey: 'test.bearer' });
  await bearer.write('saved-session');
  return { store, bearer };
}

function signOutProbe() {
  let signOut: () => Promise<void> = async () => {
    throw new Error('Probe not mounted');
  };
  function Probe() {
    signOut = useSignOut();
    return null;
  }
  return { Probe, signOut: () => signOut() };
}

function renderSignOut(args: {
  readonly time: ReturnType<typeof createHarnessClock>;
  readonly store: Awaited<ReturnType<typeof seededStorage>>['store'];
  readonly fetch: HttpFetch;
  readonly port: ReturnType<typeof createOfflineAuthClient>;
  readonly createId: () => string;
  readonly countUnshared: () => Promise<number>;
  readonly Probe: () => null;
}) {
  return render(() => (
    <ClockProvider clock={args.time.clock} timers={args.time.timers}>
      <AppLifecycleProvider value={alwaysOnLifecycle()}>
        <IdProvider createId={args.createId} random={() => 0.5}>
          <LoggerProvider value={createNoopLogger()}>
            <HttpClientProvider value={{ fetch: args.fetch }}>
              <SecureStorageStoreProvider value={args.store}>
                <ConfigServiceProvider
                  value={{ getApiUrl: () => 'http://localhost' }}
                >
                  <AuthClientProvider port={args.port}>
                    <AuthBridge countUnshared={args.countUnshared}>
                      <args.Probe />
                    </AuthBridge>
                  </AuthClientProvider>
                </ConfigServiceProvider>
              </SecureStorageStoreProvider>
            </HttpClientProvider>
          </LoggerProvider>
        </IdProvider>
      </AppLifecycleProvider>
    </ClockProvider>
  ));
}

export async function signOutFixture(options: SignOutFixtureOptions) {
  const { online, hydrated } = options;
  const time = createHarnessClock();
  const { store, bearer } = await seededStorage();
  const fetch = fixtureFetch(options);
  const inner = createInhouseAuthClient({
    baseURL: 'http://localhost',
    ...time,
    fetch,
    bearerStore: bearer,
    callbackUrl: 'test://callback',
    openAuthSession: async () => ({ type: 'cancel' }),
  });
  if (hydrated) await inner.session.refresh();
  const offline = createOfflineNetworkController(
    new KvImplInMemory(),
    silentOfflineLogger
  );
  await offline.ready();
  offline.setOffline(!online);
  const port = createOfflineAuthClient(
    offline,
    inner,
    () => online,
    async () => undefined
  );
  const probe = signOutProbe();
  const view = renderSignOut({
    time,
    store,
    fetch,
    port,
    createId: options.createId ?? (() => GUEST_ID),
    countUnshared: options.countUnshared ?? (async () => 0),
    Probe: probe.Probe,
  });
  return {
    store,
    bearer,
    port,
    signOut: probe.signOut,
    dispose: view.unmount,
  };
}
