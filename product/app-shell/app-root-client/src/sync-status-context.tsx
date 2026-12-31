import { createSteadyEffect } from '@platform/clock-client/steady';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { SyncEngineStatus } from '@platform/sync-engine-snapshots-client/sync-status';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, onCleanup } from 'solid-js';

export const BOOT_SYNC_STATUS: SyncEngineStatus = {
  connection: 'disconnected',
  online: true,
  hasSynced: false,
  hasEverSynced: false,
  lastSyncedAtMs: null,
  lastError: null,
  upgradeRequired: false,
  serverAheadMs: 0,
};

const SyncStatusContext =
  defineContext<Accessor<SyncEngineStatus>>('SyncStatus');

type SyncStatusPublisher = (read: Accessor<SyncEngineStatus>) => void;

const SyncStatusPublisherContext = defineContext<SyncStatusPublisher>(
  'SyncStatusPublisher'
);

const SyncStatusProvider = SyncStatusContext.Provider;

export const useSyncStatus = SyncStatusContext.use;

function useSyncStatusPublisher(): SyncStatusPublisher {
  return SyncStatusPublisherContext.use();
}

/**
 * Boot-time status for chrome above the SQLite gate. Nest under
 * `ClientEnvProvider` / shell; the ready tree calls {@link useSyncStatusPublisher}.
 */
export function SyncStatusRoot(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [source, setSource] = createSignal<{
    read: Accessor<SyncEngineStatus>;
  }>({ read: () => BOOT_SYNC_STATUS });
  const publish: SyncStatusPublisher = (read) => setSource({ read });
  const status = () => source().read();
  return (
    <SyncStatusPublisherContext.Provider value={publish}>
      <SyncStatusProvider value={status}>{props.children}</SyncStatusProvider>
    </SyncStatusPublisherContext.Provider>
  );
}

/**
 * Pushes `engine.status` into the outer {@link SyncStatusRoot} while mounted.
 * Must run under `SyncEngineProvider` + {@link SyncStatusRoot}.
 */
export function SyncStatusLiveBridge(props: {
  readonly children: JSX.Element;
  readonly status: Accessor<SyncEngineStatus>;
}): JSX.Element {
  const publish = useSyncStatusPublisher();
  createSteadyEffect(
    () => props.status,
    (read) => {
      publish(read);
    }
  );
  onCleanup(() => {
    publish(() => BOOT_SYNC_STATUS);
  });
  return <>{props.children}</>;
}
