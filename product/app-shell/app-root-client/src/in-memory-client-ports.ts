import { createTimerAnimationFramePort } from '@platform/clock-shared/frame-scheduler';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { createRecordingClipboard } from '@platform/device-shared/clipboard';
import { createRecordingHaptics } from '@platform/device-shared/haptics';
import { createMotionPreference } from '@platform/device-shared/motion-preference';
import { createInMemoryNetworkStatePort } from '@platform/device-shared/network-state';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { recordAudioPlayback } from '@platform/sounds-shared/recording-audio-playback-port';
import { alwaysOnLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { createSessionIdentityPort } from '@platform/uuid-shared/session-identity';
import type {
  AnimationFramePort,
  ClientEnv,
} from '@product/app-env-client/client-env';
import type { DevMenuItem, DevMenuPort } from '@product/app-root-shared/ports';
import {
  createAlwaysOwnerSyncLease,
  createInMemorySyncLeasePort,
} from '@product/app-sync-shared/sync-lease-port';

export type InMemoryClientPorts = Pick<
  ClientEnv,
  | 'network'
  | 'lifecycle'
  | 'clipboard'
  | 'haptics'
  | 'audio'
  | 'motion'
  | 'devMenu'
  | 'objectStore'
  | 'syncLease'
  | 'sessionIdentity'
  | 'frame'
  | 'origin'
  | 'hardReload'
>;

function createNoopAnimationFramePort(): AnimationFramePort {
  let nextHandle = 1;
  return {
    request: () => nextHandle++,
    cancel: () => undefined,
  };
}

function createInMemoryDevMenuPort(): DevMenuPort {
  const items: DevMenuItem[] = [];
  return {
    registerItems: (registered) => {
      items.splice(0, items.length, ...registered);
      return Promise.resolve();
    },
  };
}

export function createInMemoryClientPorts(options?: {
  readonly clock?: Pick<Clock, 'now'>;
  readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly origin?: string;
}): InMemoryClientPorts {
  const originValue = options?.origin ?? 'http://localhost';
  const identities = new Map<string, string>();
  const claims = createInMemorySyncLeasePort();
  return {
    motion: createMotionPreference(),
    network: createInMemoryNetworkStatePort(),
    lifecycle: alwaysOnLifecycle(),
    clipboard: createRecordingClipboard(),
    haptics: createRecordingHaptics(),
    audio: recordAudioPlayback(createInMemoryAudioPlaybackPort()),
    devMenu: createInMemoryDevMenuPort(),
    objectStore: new ObjectStoreImplInMemory(),
    syncLease: createAlwaysOwnerSyncLease(),
    sessionIdentity: createSessionIdentityPort({
      storage: {
        read: (key) => Promise.resolve(identities.get(key) ?? null),
        write: (key, value) => {
          if (value === null) identities.delete(key);
          else identities.set(key, value);
          return Promise.resolve();
        },
      },
      claim: claims.acquire,
    }),
    frame:
      options?.clock !== undefined && options.timers !== undefined
        ? createTimerAnimationFramePort(options.clock, options.timers)
        : createNoopAnimationFramePort(),
    origin: () => originValue,
    hardReload: () => undefined,
  };
}
