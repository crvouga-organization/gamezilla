import type { LocalSyncStatusStore } from '@platform/sync-engine-snapshots-client/local-sync-status';
import { detachPush } from './attach-configured-push';
import {
  attachLiveUpdates,
  type UploadingState,
  wantsLiveSocket,
} from './local-sync-engine-services';
import { warmMergeProgramReplay } from './merge-preparation';

export const LIVE_SOCKET_BACKGROUND_GRACE_MS = 30_000;

export function startUploads(state: UploadingState): void {
  if (!state.uploads.enabled) return;
  state.uploadQueue.start();
  if (state.options.serverDemand.hasAccount()) state.blobs.start();
}

export function wakeUploads(
  state: Pick<UploadingState, 'uploadQueue' | 'blobs' | 'options'>
): void {
  state.uploadQueue.wake();
  state.blobs.wake();
  warmMergeProgramReplay(state.options.db, state.options.getMutationEnv());
}

export function takeOverUploads(
  state: UploadingState,
  getMergeDeps: Parameters<typeof attachLiveUpdates>[1]
): void {
  if (state.uploads.enabled) return;
  state.uploads.enabled = true;
  if (!state.connected) return;
  state.runtime.checks.reset();
  startUploads(state);
  wakeUploads(state);
  void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
}

export function cancelBackgroundDetach(state: UploadingState): void {
  if (state.backgroundDetachTimer == null) return;
  state.options.timers.clearTimeout(state.backgroundDetachTimer);
  state.backgroundDetachTimer = null;
}

export function scheduleBackgroundDetach(state: UploadingState): void {
  cancelBackgroundDetach(state);
  if (state.liveSocketBackgrounded === true) return;
  state.backgroundDetachTimer = state.options.timers.setTimeout(() => {
    state.backgroundDetachTimer = null;
    state.liveSocketBackgrounded = true;
    if (state.connected) detachPush(state);
  }, LIVE_SOCKET_BACKGROUND_GRACE_MS);
}

export function ensurePushFor(
  state: UploadingState,
  getMergeDeps: Parameters<typeof attachLiveUpdates>[1]
): () => void {
  return () => {
    if (!state.connected) return;
    void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
  };
}

export function resumeLiveSocketOnForeground(
  state: UploadingState,
  getMergeDeps: Parameters<typeof attachLiveUpdates>[1]
): void {
  cancelBackgroundDetach(state);
  if (state.liveSocketBackgrounded !== true) return;
  state.liveSocketBackgrounded = false;
  if (state.connected && wantsLiveSocket(state)) {
    void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
  }
}

export function createEngineConnectivityHandlers(
  state: UploadingState,
  deps: {
    readonly observeOnline: (online: boolean) => void;
    readonly onBackground: () => void;
    readonly getMergeDeps: Parameters<typeof attachLiveUpdates>[1];
  }
) {
  return {
    observe: deps.observeOnline,
    backgrounded: () => {
      deps.onBackground();
      scheduleBackgroundDetach(state);
    },
    foregrounded: () => resumeLiveSocketOnForeground(state, deps.getMergeDeps),
  };
}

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
  state.options.serverDemand.onLiveSocketChange((needed) => {
    if (!state.connected) return;
    if (!needed) {
      detachPush(state);
      return;
    }
    if (wantsLiveSocket(state)) {
      void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
    }
  });
}
