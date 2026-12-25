import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { Accessor } from 'solid-js';

export function useSpacesListReady(): Accessor<boolean> {
  return useSyncEngine().paintReady;
}
