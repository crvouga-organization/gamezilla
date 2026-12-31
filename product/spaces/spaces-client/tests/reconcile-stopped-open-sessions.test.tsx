import { afterEach, expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import * as deviceIdModule from '@product/auth-client/use-device-id';
import * as localSoloModule from '@product/spaces-client/local-solo-spaces';
import { ReconcileStoppedOpenSessions } from '@product/spaces-client/reconcile-stopped-open-sessions';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { fakeMutationClient } from './solo-space-doubles';
import { syncEngineDouble, watchRows } from './sync-engine-double';

afterEach(cleanup);

function makeLocalSoloDouble(
  ready: () => boolean,
  isLocal: (spaceId: string) => boolean
): localSoloModule.LocalSoloSpaces {
  return {
    ready,
    whenReady: async () => undefined,
    isLocal,
    isActiveLocal: isLocal,
    isSharing: () => false,
    register: async () => undefined,
    setTitle: async () => undefined,
    markStopped: async () => undefined,
    whileKept: async () => false,
    waitUntilPromoted: async () => 'promoted',
    promote: async () => undefined,
  };
}

function mountReconciler(options: {
  readonly rows: readonly { readonly space_id: string }[];
  readonly localSolo: localSoloModule.LocalSoloSpaces | null;
}) {
  const time = createHarnessClock();
  const mutations = fakeMutationClient();
  const engine = syncEngineDouble({
    watch: watchRows(() => ({
      rows: () => [...options.rows],
      hydrated: () => true,
      subscribe: () => () => undefined,
    })),
  });
  const stubs = [
    spyOn(deviceIdModule, 'useDeviceId').mockReturnValue(() => 'device-1'),
    spyOn(localSoloModule, 'useOptionalLocalSoloSpaces').mockReturnValue(
      options.localSolo
    ),
  ];

  render(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SyncEngineProvider value={engine}>
        <MutationClientContext value={mutations.client}>
          <ReconcileStoppedOpenSessions />
        </MutationClientContext>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  flush();

  return {
    calls: mutations.calls,
    advance: () => {
      time.clock.advance(0);
      flush();
    },
    [Symbol.dispose]: () => {
      cleanup();
      for (const stub of stubs) stub.mockRestore();
    },
  };
}

test('skips server reconciliation while localSoloSpaces is not ready', () => {
  const [ready, setReady] = createSignal(false);
  using view = mountReconciler({
    rows: [{ space_id: 'space-1' }],
    localSolo: makeLocalSoloDouble(ready, () => false),
  });
  view.advance();
  expect(view.calls).toEqual([]);

  setReady(true);
  flush();
  view.advance();
  expect(view.calls).toEqual([{ name: 'closeEndedOpenSessions', args: {} }]);
});

test('skips server reconciliation when all stopped spaces are local solo', () => {
  using view = mountReconciler({
    rows: [{ space_id: 'local-1' }, { space_id: 'local-2' }],
    localSolo: makeLocalSoloDouble(
      () => true,
      (id) => id.startsWith('local-')
    ),
  });
  view.advance();
  expect(view.calls).toEqual([]);
});

test('runs server reconciliation when a stopped non-local space exists alongside a local solo space', () => {
  using view = mountReconciler({
    rows: [{ space_id: 'local-1' }, { space_id: 'shared-1' }],
    localSolo: makeLocalSoloDouble(
      () => true,
      (id) => id === 'local-1'
    ),
  });
  view.advance();
  expect(view.calls).toEqual([{ name: 'closeEndedOpenSessions', args: {} }]);
});

test('runs server reconciliation when localSoloSpaces provider is absent', () => {
  using view = mountReconciler({
    rows: [{ space_id: 'shared-1' }],
    localSolo: null,
  });
  view.advance();
  expect(view.calls).toEqual([{ name: 'closeEndedOpenSessions', args: {} }]);
});
