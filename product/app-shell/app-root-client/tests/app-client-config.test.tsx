import { expect, mock, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createSharedWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { ScreenQueryOpening } from '@platform/sync-engine-snapshots-client/screen-query-opening';
import { createServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import { Observation } from '@platform/ui-evidence-client/testing';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { AppClientConfig } from '@product/app-root-client/app-client-config';
import { useSignInCapabilities } from '@product/auth-client/sign-in-capabilities-context';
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
  serverDemand?: ReturnType<typeof createServerDemand>
) {
  const pool = createAppSyncEnginePool({ loadMutations: async () => ({}) });
  return render(() => (
    <ClientEnvProvider
      env={clientEnvDouble(
        serverDemand === undefined ? undefined : { serverDemand }
      )}
      syncEnginePool={pool}
    >
      <SyncEngineProvider value={source.engine}>
        <AppClientConfig>{children()}</AppClientConfig>
      </SyncEngineProvider>
    </ClientEnvProvider>
  ));
}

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
  const view = renderSession(source, () => <ConfigReader />, demand);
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
