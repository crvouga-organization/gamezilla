import { expect, mock, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createHealthOriginAvailability } from '@platform/http-client-shared/origin-availability';
import { createSharedWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { ScreenQueryOpening } from '@platform/sync-engine-snapshots-client/screen-query-opening';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { Observation } from '@platform/ui-evidence-client/testing';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { AppClientConfig } from '@product/app-root-client/app-client-config';
import { AppInfrastructureProvider } from '@product/app-root-client/app-infrastructure-provider';
import { LocalIdentityProvider } from '@product/app-root-client/identity-context';
import { setOriginAvailability } from '@product/app-root-client/origin-availability-for-env';
import { useSignInCapabilities } from '@product/auth-client/sign-in-capabilities-context';
import { SESSION_TOKEN_KEY } from '@product/auth-shared/auth-storage-keys';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush, Loading } from 'solid-js';
import { clientEnvDouble } from './client-env-double';
import { syncEngineDouble } from './sync-engine-double';

function SignIn() {
  const auth = useSignInCapabilities();
  return <Observation>{auth.google ? 'Google' : 'Guest'}</Observation>;
}

function ConfigReader() {
  const { config } = useClientConfig();
  return (
    <Observation>{config().billing_enabled ? 'Paid' : 'Free'}</Observation>
  );
}

function configSource(hydrated = true) {
  let rows: { id: string; value: string }[] = [];
  let notify = () => {};
  const close = mock(() => {});
  const registry = createSharedWatchRegistry(() => ({
    getSnapshot: () => rows,
    getHydrated: () => hydrated,
    isCurrent: () => hydrated,
    subscribe: (listener) => {
      notify = listener;
      return () => {};
    },
    close,
  }));
  const ensurePush = mock(() => {});
  const engine = syncEngineDouble({ watch: registry.watch, ensurePush });
  const watch = spyOn(engine, 'watch');
  const enable = () => {
    rows = [
      { id: 'google_enabled', value: 'true' },
      { id: 'billing_enabled', value: 'true' },
      { id: 'pubsub_url', value: '/live' },
    ];
    hydrated = true;
    notify();
    flush();
  };
  return { engine, watch, ensurePush, enable, close };
}

function renderSession(
  source: ReturnType<typeof configSource>,
  children: () => JSX.Element,
  env = clientEnvDouble()
) {
  const pool = createAppSyncEnginePool({ loadMutations: async () => ({}) });
  return render(() => (
    <ClientEnvProvider env={env} syncEnginePool={pool}>
      <AppInfrastructureProvider>
        <LocalIdentityProvider>
          <SyncEngineProvider value={source.engine}>
            <AppClientConfig>{children()}</AppClientConfig>
          </SyncEngineProvider>
        </LocalIdentityProvider>
      </AppInfrastructureProvider>
    </ClientEnvProvider>
  ));
}

test('only a signed-in reconnect asks for fresh client configuration', () => {
  const source = configSource();
  const unsubscribe = mock(() => {});
  const ask = spyOn(source.engine, 'subscribeQuery').mockImplementation(() => ({
    waitForFirstSync: async () => undefined,
    unsubscribe,
  }));
  const refresh = spyOn(source.engine, 'refreshQueries');
  const demand = createServerDemand();
  const { lifecycle, setOnline, setForeground } = createControllableLifecycle();
  const env = clientEnvDouble({ lifecycle, serverDemand: demand });
  const origin = createHealthOriginAvailability({
    ...createHarnessClock(),
    healthUrl: 'https://api.test/api/health',
    fetch: env.server,
  });
  setOriginAvailability(env, origin);
  const view = renderSession(source, () => <ConfigReader />, env);
  const reconnect = () => {
    setOnline(false);
    flush();
    setOnline(true);
    flush();
  };
  try {
    reconnect();
    expect(ask).not.toHaveBeenCalled();
    expect(demand.isNeeded()).toBe(false);

    demand.need('session');
    env.secureStorage.setValue(SESSION_TOKEN_KEY, 'test-session');
    flush();
    reconnect();
    expect(ask).not.toHaveBeenCalled();
    origin.noteSuccess();
    flush();
    expect(ask.mock.calls).toEqual([['clientConfig', {}, { asksAgain: true }]]);
    setForeground(false);
    flush();
    setForeground(true);
    flush();
    expect(ask).toHaveBeenCalledTimes(1);
    reconnect();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(demand.needsLiveSocket()).toBe(false);
    expect(refresh).not.toHaveBeenCalled();

    env.secureStorage.setValue(SESSION_TOKEN_KEY, null);
    flush();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
    reconnect();
    expect(ask).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
  }
});

test('sign-in, live push and screen readers share one configuration observer', () => {
  const source = configSource();
  const { timers } = createHarnessClock();
  const view = renderSession(source, () => (
    <>
      <SignIn />
      <ConfigReader />
      <ScreenQueryOpening value={timers}>
        <ConfigReader />
      </ScreenQueryOpening>
    </>
  ));
  try {
    expect(view.container.textContent).toBe('GuestFreeFree');
    expect(source.ensurePush).not.toHaveBeenCalled();
    source.enable();
    expect(view.container.textContent).toBe('GooglePaidPaid');
    expect(source.ensurePush).toHaveBeenCalledTimes(1);
    expect(source.watch).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
  expect(source.close).toHaveBeenCalledTimes(1);
});

test('an embedded engine reads its own account configuration', () => {
  const outer = configSource();
  const inner = configSource();
  const view = renderSession(outer, () => (
    <>
      <ConfigReader />
      <SyncEngineProvider value={inner.engine}>
        <ConfigReader />
      </SyncEngineProvider>
    </>
  ));
  try {
    inner.enable();
    expect(view.container.textContent).toBe('FreePaid');
    expect(outer.watch).toHaveBeenCalledTimes(1);
    expect(inner.watch).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});

test('an opening screen waits for the first local configuration', async () => {
  const source = configSource(false);
  const { timers } = createHarnessClock();
  const view = renderSession(source, () => (
    <Loading fallback="Opening">
      <ScreenQueryOpening value={timers}>
        <ConfigReader />
      </ScreenQueryOpening>
    </Loading>
  ));
  try {
    expect(view.container.textContent).toBe('Opening');
    source.enable();
    await Promise.resolve();
    flush();
    expect(view.container.textContent).toBe('Paid');
  } finally {
    view.unmount();
  }
});

test('hydrating pubsub_url does not attach push until a live socket hold is active', () => {
  const source = configSource();
  const demand = createServerDemand();
  demand.need('session');
  const view = renderSession(
    source,
    () => <ConfigReader />,
    clientEnvDouble({ serverDemand: demand })
  );
  try {
    source.enable();
    expect(source.ensurePush).not.toHaveBeenCalled();

    const releaseFirst = demand.holdLiveSocket('friends-list');
    const releaseSecond = demand.holdLiveSocket('notifications-inbox');
    flush();
    expect(source.ensurePush).toHaveBeenCalledTimes(1);

    releaseFirst();
    flush();
    expect(demand.needsLiveSocket()).toBe(true);
    releaseSecond();
    flush();
    expect(demand.needsLiveSocket()).toBe(false);
    expect(source.ensurePush).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});
