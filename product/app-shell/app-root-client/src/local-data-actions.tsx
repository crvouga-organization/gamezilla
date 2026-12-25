import { deferredModule } from '@platform/async-shared/deferred';
import { useTimers } from '@platform/clock-client/solid';
import { useLogger } from '@platform/logger-client/solid';
import { useSecureStorageStore } from '@platform/secure-storage-client/solid';
import type { SecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { OPFS_WIPE_CHANNEL } from '@product/app-env-client/opfs-wipe-channel';
import { SyncLocalDataActionsContext } from '@product/auth-client/sync-local-data-actions-context';
import { LAST_LOCAL_ACCOUNT_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { SessionCapabilityStore } from '@product/auth-shared/session-capability';
import type { JSX } from '@solidjs/web';
import { clearLocalDatabaseReady } from './local-db-boot-marker';

type SyncLocalDataDeps = {
  readonly store: SecureStorageStore;
  readonly clearLocalData: () => Promise<void>;
  readonly wipeWebOpfsAndReload: () => Promise<void>;
  readonly resetLocalStorage?: (returnTo?: string) => Promise<void>;
};

const CLEAR_WEB_CLIENT_STATE = deferredModule(
  () => import('@platform/browser-client/clear-web-client-state')
);
const RECOVER_IN_PROCESS = deferredModule(
  () => import('@platform/sql-client-sqlite-web-client/recover-in-process')
);

async function clearLocalDatabaseAndReloadWithDeps(
  d: SyncLocalDataDeps
): Promise<void> {
  clearLocalDatabaseReady();
  if (d.resetLocalStorage !== undefined) {
    await d.clearLocalData();
    await new SessionCapabilityStore(d.store).clear();
    await d.store.write(LAST_LOCAL_ACCOUNT_ID_KEY, null);
    await d.resetLocalStorage('/');
    return;
  }
  if (typeof window !== 'undefined') {
    const { clearWebClientPersistentState } =
      await CLEAR_WEB_CLIENT_STATE.load();
    await clearWebClientPersistentState();
  }
  await d.wipeWebOpfsAndReload();
  await d.clearLocalData();
  await new SessionCapabilityStore(d.store).clear();
  await d.store.write(LAST_LOCAL_ACCOUNT_ID_KEY, null);
}

export function SyncLocalDataActions(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useOptionalClientEnv();
  const store = useSecureStorageStore();
  const engine = useSyncEngineInstance();
  const timers = useTimers();
  const log = useLogger('local-data-actions');

  const deps: SyncLocalDataDeps = {
    store,
    clearLocalData: () => engine.clearLocalData(),
    ...(env?.resetLocalStorage === undefined
      ? {}
      : { resetLocalStorage: env.resetLocalStorage }),
    wipeWebOpfsAndReload: async () => {
      const { runWebOpfsRecoveryAndReload } = await RECOVER_IN_PROCESS.load();
      return runWebOpfsRecoveryAndReload({
        timers,
        logger: log,
        wipeChannel: OPFS_WIPE_CHANNEL,
        returnTo: '/',
      });
    },
  };

  const actions = {
    clearLocalDatabaseAndReload: () =>
      clearLocalDatabaseAndReloadWithDeps(deps),
  };

  return (
    <SyncLocalDataActionsContext value={actions}>
      {props.children}
    </SyncLocalDataActionsContext>
  );
}
