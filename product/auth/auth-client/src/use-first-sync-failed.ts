import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { Accessor } from 'solid-js';

export function useFirstSyncFailed(): Accessor<boolean> {
  const { status } = useSyncEngine();
  return () => !status().hasEverSynced && status().lastError !== null;
}
