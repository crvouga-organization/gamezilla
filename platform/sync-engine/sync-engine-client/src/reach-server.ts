import type { LocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import {
  attachLiveUpdates,
  startUploads,
  type UploadingState,
  wakeUploads,
} from './local-sync-engine-services';

export function reachServerWhenNeeded(
  state: UploadingState & { readonly status: LocalSyncStatusStore },
  getMergeDeps: Parameters<typeof attachLiveUpdates>[1]
): void {
  state.options.serverDemand.onNeeded(() => {
    if (!state.connected) return;
    state.status.patch({ connection: 'syncing' });
    startUploads(state);
    wakeUploads(state);
    void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
  });
}
