import { expect, mock, spyOn, test } from 'bun:test';
import { useClientConfig } from '@libs/app-config-client-ts/use-client-config';
import { ClientEnvProvider } from '@libs/app-env-client-ts/client-env-context';
import { createAppSyncEnginePool } from '@libs/app-env-client-ts/sync-engine-pool';
import { AppClientConfig } from '@libs/app-root-client-ts/app-client-config';
import { useSignInCapabilities } from '@libs/auth-client-ts/sign-in-capabilities-context';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ScreenQueryOpening } from '@pkgs/sync-engine-client-ts/screen-query-opening';
import { createSharedWatchRegistry } from '@pkgs/sync-engine-client-ts/shared-watch-registry';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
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
  children: () => JSX.Element
) {
  const pool = createAppSyncEnginePool({ loadMutations: async () => ({}) });
  return render(() => (
    <ClientEnvProvider env={clientEnvDouble()} syncEnginePool={pool}>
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
