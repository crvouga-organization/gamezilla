import { deferredComponent } from '@platform/async-client/deferred-component';
import { useMyDeviceId } from '@product/auth-client/use-current-user';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, For } from 'solid-js';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRooms,
  useSpaceOpenRoomsPendingClear,
} from './space-open-rooms-store';
import { useOpenSpaceSessionIds } from './use-open-space-session-ids';

const SpaceRoomCandidate = deferredComponent(
  () => import('./space-open-room-slot'),
  'SpaceRoomCandidate',
  { fallback: () => null }
);

/**
 * A person is present in the space they are viewing. A host stays available
 * while their app is online, including in the lobby. Guests stay connected
 * from the lobby so their spaces open already up to date, but that connection
 * does not count them as present.
 */
export function SpaceOpenRoomsProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const sessions = useOpenSpaceSessionIds();
  const stableIds = createMemo<readonly string[]>((previous) =>
    sessions.isLoading() ? (previous ?? []) : sessions.spaceIds()
  );
  const mountedIds = createMemo(() => {
    if (sessions.isLoading()) {
      return Array.from(new Set([...stableIds(), ...sessions.spaceIds()]));
    }
    return sessions.spaceIds();
  });

  return (
    <SpaceOpenRoomsStoreProvider>
      <SpaceRoomCandidates spaceIds={mountedIds()} />
      {props.children}
    </SpaceOpenRoomsStoreProvider>
  );
}

/**
 * A tab keeps one device id for as long as it shows a space, also while the
 * person leaves and joins again. A second id would look like another device,
 * and the room could give control to the one that is about to disconnect.
 */
function SpaceRoomCandidates(props: {
  readonly spaceIds: readonly string[];
}): JSX.Element {
  const rooms = useSpaceOpenRooms();
  const clearPending = useSpaceOpenRoomsPendingClear();
  const deviceId = useMyDeviceId();
  let previousIds = new Set<string>();
  const leftIds = new Set<string>();
  const viewedIds = createMemo(() =>
    Array.from(new Set([...props.spaceIds, ...rooms.viewingIds()]))
  );
  createEffect(
    () => ({
      currentIds: new Set(props.spaceIds),
      viewingIds: rooms.viewingIds(),
      device: deviceId(),
    }),
    (now) => {
      for (const spaceId of previousIds) {
        if (now.currentIds.has(spaceId)) continue;
        clearPending?.(spaceId);
        rooms.history.forget(spaceId);
        leftIds.add(spaceId);
      }
      previousIds = now.currentIds;
      for (const spaceId of leftIds) {
        const isBack = now.currentIds.has(spaceId);
        if (!isBack && now.viewingIds.has(spaceId)) continue;
        leftIds.delete(spaceId);
        if (!isBack) rooms.clearClientId(spaceId, now.device);
      }
    }
  );
  return (
    <For each={viewedIds()}>
      {(spaceId) => (
        <SpaceRoomCandidate
          spaceId={spaceId}
          isOpen={props.spaceIds.includes(spaceId)}
        />
      )}
    </For>
  );
}
