import { useMyDeviceId, useMyId } from '@libs/auth-client-ts/use-current-user';
import { isViewerSpaceHost } from '@libs/spaces-shared-ts/resolve-space-presence';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useMutationFeedback } from '@pkgs/sync-engine-client-ts/use-mutation-feedback';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, For, Show } from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { useSpaceModuleReady } from './space-module-context';
import {
  SpaceOpenRoomsStoreProvider,
  useSpaceOpenRooms,
  useSpaceOpenRoomsPendingClear,
} from './space-open-rooms-store';
import { useOpenSpaceSessionIds } from './use-open-space-session-ids';
import { SpaceField, useSpaceColumns } from './use-space-column';
import { useSpaceJoinSnapshot } from './use-space-join-snapshot';

const SpaceOpenRoomSlot = deferredComponent(
  () => import('./space-open-room-slot'),
  'SpaceOpenRoomSlot',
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
      <SpaceOpenRoomSlots spaceIds={mountedIds()} />
      {props.children}
    </SpaceOpenRoomsStoreProvider>
  );
}

function SpaceOpenRoomSlots(props: {
  readonly spaceIds: readonly string[];
}): JSX.Element {
  const rooms = useSpaceOpenRooms();
  const clearPending = useSpaceOpenRoomsPendingClear();
  const deviceId = useMyDeviceId();
  let previousIds = new Set<string>();
  const viewedIds = createMemo(() =>
    Array.from(new Set([...props.spaceIds, ...rooms.viewingIds()]))
  );
  createEffect(
    () => ({ currentIds: new Set(props.spaceIds), device: deviceId() }),
    (now) => {
      for (const spaceId of previousIds) {
        if (now.currentIds.has(spaceId)) continue;
        clearPending?.(spaceId);
        rooms.clearClientId(spaceId, now.device);
      }
      previousIds = now.currentIds;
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

function SpaceRoomCandidate(props: {
  readonly spaceId: string;
  readonly isOpen: boolean;
}): JSX.Element {
  const rooms = useSpaceOpenRooms();
  const myId = useMyId();
  const space = useSpaceColumns(() => props.spaceId);
  const hostMemberId = space.column(SpaceField.hostMemberId);
  const hostAccountId = space.column(SpaceField.hostAccountId);
  const stoppedAt = space.column(SpaceField.stoppedAt);
  const feedback = useMutationFeedback('joinSpace', () => ({
    spaceId: props.spaceId,
  }));
  const admitted = createMemo(
    () =>
      props.isOpen &&
      (isViewerSpaceHost(
        {
          host_member_id: hostMemberId(),
          host_account_id: hostAccountId(),
          stopped_at: stoppedAt(),
        },
        myId()
      ) ||
        feedback() === null ||
        feedback()?.status === 'confirmed')
  );
  const preview = useSpaceJoinSnapshot(
    () => props.spaceId,
    () => false
  );
  const moduleReady = useSpaceModuleReady();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const needsRoom = createMemo(
    () =>
      props.isOpen ||
      (rooms.viewingIds().has(props.spaceId) && preview().status === 'live')
  );
  createEffect(
    () => ({
      pending: needsRoom() && !moduleReady(),
      viewing: rooms.viewingIds().has(props.spaceId),
    }),
    ({ pending }) => {
      if (pending) ensureGamesLoaded();
    }
  );
  return (
    <Show when={moduleReady() && needsRoom()}>
      <Show
        when={admitted()}
        fallback={
          <SpaceOpenRoomSlot spaceId={props.spaceId} admitted={false} />
        }
      >
        <SpaceOpenRoomSlot spaceId={props.spaceId} admitted />
      </Show>
    </Show>
  );
}
