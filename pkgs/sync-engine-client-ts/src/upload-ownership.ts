import type { EngineBlobRuntime } from '@pkgs/sync-engine-snapshots-client-ts/engine-blobs';
import { attachPushIfConfigured } from './attach-configured-push';
import type { MutationUploadQueue } from './mutation-upload-queue';

type PushArgs = Parameters<typeof attachPushIfConfigured>;

export type UploadingState = PushArgs[0] & {
  readonly uploads: { enabled: boolean };
  readonly uploadQueue: Pick<MutationUploadQueue, 'start' | 'wake'>;
  readonly blobs: Pick<EngineBlobRuntime, 'start' | 'wake'>;
  readonly reportError: (error: unknown) => void;
};

export function startUploads(state: UploadingState): void {
  if (!state.uploads.enabled) return;
  state.uploadQueue.start();
  state.blobs.start();
}

export function wakeUploads(
  state: Pick<UploadingState, 'uploadQueue' | 'blobs'>
): void {
  state.uploadQueue.wake();
  state.blobs.wake();
}

export async function attachLiveUpdates(
  state: UploadingState,
  getMergeDeps: PushArgs[1]
): Promise<void> {
  if (!state.uploads.enabled) return;
  await attachPushIfConfigured(state, getMergeDeps);
}

export function takeOverUploads(
  state: UploadingState,
  getMergeDeps: PushArgs[1]
): void {
  if (state.uploads.enabled) return;
  state.uploads.enabled = true;
  if (!state.connected) return;
  startUploads(state);
  wakeUploads(state);
  void attachLiveUpdates(state, getMergeDeps).catch(state.reportError);
}
